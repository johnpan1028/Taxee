/**
 * 税筹计算器 v2.0 - 重构版本
 * 实现：身份→路径→平台的选择顺序，实时计算，动态流转图
 */

// 全局状态
let currentScenarios = [];
let isCalculating = false;
let currentChart = null;
let debounceTimer = null;

// 约束配置
const CONSTRAINTS = {
    // 身份定义（用于内地个税政策）
    identities: [
        { 
            key: 'individual', 
            name: '中国内地个人',
            description: '适用个人所得税累进税率',
            taxModel: 'individual_progressive'
        },
        { 
            key: 'selfEmployed', 
            name: '个体户工作室',
            description: '适用经营所得税率',
            taxModel: 'self_employed'
        },
        { 
            key: 'personalCompany', 
            name: '个人公司',
            description: '适用分红个人所得税',
            taxModel: 'dividend_tax'
        }
    ],

    // 资金路径定义（用于通道费用与中间实体税）
    routes: {
        'cn_personal': {
            name: '内地个人账户',
            description: 'USD → CNY 直接结汇',
            fxPath: ['USD', 'CNY'],
            channelFee: 0.003, // 0.3%
            entityTax: null // 无中间实体税
        },
        'cn_self_employed': {
            name: '个体户账户',
            description: 'USD → CNY 个体户结汇',
            fxPath: ['USD', 'CNY'],
            channelFee: 0.003, // 0.3%
            entityTax: null
        },
        'cn_company': {
            name: '大陆公司对公账户',
            description: 'USD → CNY 对公结汇',
            fxPath: ['USD', 'CNY'],
            channelFee: 0.003, // 0.3%
            entityTax: null
        },
        'hk_company': {
            name: '香港公司账户',
            description: 'USD → HKD → CNY 经港结汇',
            fxPath: ['USD', 'HKD', 'CNY'],
            channelFee: 0.005, // 0.5%
            entityTax: {
                type: 'hk_profits_tax',
                rates: [
                    { threshold: 0, rate: 0.0825, limit: 2000000 }, // 首200万港币 8.25%
                    { threshold: 2000000, rate: 0.165, limit: null } // 超过200万 16.5%
                ]
            }
        },
        'us_company': {
            name: '美国公司账户',
            description: 'USD → CNY 美企回流',
            fxPath: ['USD', 'CNY'],
            channelFee: 0.005, // 0.5%
            entityTax: {
                type: 'us_corporate_tax',
                rates: [
                    { threshold: 0, rate: 0.21, limit: null }, // 联邦税21%
                    { threshold: 0, rate: 0.03, limit: null }  // 州税占位3%
                ]
            }
        }
    },

    // 支付平台定义
    platforms: [
        {
            key: 'stripe',
            name: 'Stripe',
            defaultFee: { percent: 2.9, fixed: 0.3 },
            allowedRoutes: ['hk_company', 'us_company'] // 仅支持境外公司路径
        },
        {
            key: 'paypal',
            name: 'PayPal',
            defaultFee: { percent: 4.4, fixed: 0.3 },
            allowedRoutes: ['cn_personal', 'cn_self_employed', 'cn_company', 'hk_company', 'us_company'] // 支持所有路径
        },
        {
            key: 'appstore',
            name: 'App Store',
            defaultFee: { percent: 15, fixed: 0 },
            allowedRoutes: ['cn_personal', 'cn_self_employed', 'cn_company', 'hk_company', 'us_company']
        },
        {
            key: 'googleplay',
            name: 'Google Play',
            defaultFee: { percent: 15, fixed: 0 },
            allowedRoutes: ['cn_personal', 'cn_self_employed', 'cn_company', 'hk_company', 'us_company']
        }
    ]
};

/**
 * 初始化应用
 */
async function initApp() {
    console.log('初始化税筹计算器 v2.0...');
    
    // 初始化表单选项
    initializeFormOptions();
    
    // 绑定事件
    bindFormEvents();
    
    // 恢复保存的数据
    restoreFormData();
    
    // 初始化汇率数据
    await initializeExchangeRates();
    
    console.log('应用初始化完成');
}

/**
 * 初始化汇率数据
 */
async function initializeExchangeRates() {
    try {
        console.log('正在获取实时汇率...');
        showExchangeRateStatus('正在获取实时汇率...', 'info');
        
        const rates = await ExchangeRateAPI.getRates();
        
        // 更新表单中的汇率字段
        const usdToCnyInput = document.getElementById('usdToCnyRate');
        const usdToHkdInput = document.getElementById('usdToHkdRate');
        const hkdToCnyInput = document.getElementById('hkdToCnyRate');
        
        if (usdToCnyInput) usdToCnyInput.value = rates.usdToCny.toFixed(4);
        if (usdToHkdInput) usdToHkdInput.value = rates.usdToHkd.toFixed(4);
        if (hkdToCnyInput) hkdToCnyInput.value = rates.hkdToCny.toFixed(4);
        
        const lastUpdate = ExchangeRateAPI.getLastUpdateTime();
        const timeStr = lastUpdate ? lastUpdate.toLocaleString('zh-CN') : '刚刚';
        showExchangeRateStatus(`汇率已更新 (${timeStr})`, 'success');
        
        // 触发重新计算
        triggerRealTimeCalculation();
        
    } catch (error) {
        console.error('获取汇率失败:', error);
        showExchangeRateStatus('汇率获取失败，使用默认值', 'warning');
    }
}

/**
 * 显示汇率状态信息
 */
function showExchangeRateStatus(message, type = 'info') {
    // 查找或创建状态显示元素
    let statusElement = document.getElementById('exchangeRateStatus');
    if (!statusElement) {
        statusElement = document.createElement('div');
        statusElement.id = 'exchangeRateStatus';
        statusElement.className = 'alert alert-dismissible fade show';
        statusElement.style.cssText = 'position: fixed; top: 20px; right: 20px; z-index: 9999; min-width: 300px;';
        
        // 添加关闭按钮
        statusElement.innerHTML = `
            <span class="status-message"></span>
            <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
        `;
        
        document.body.appendChild(statusElement);
    }
    
    // 更新状态
    const messageElement = statusElement.querySelector('.status-message');
    if (messageElement) messageElement.textContent = message;
    
    // 更新样式
    statusElement.className = `alert alert-${type} alert-dismissible fade show`;
    statusElement.style.cssText = 'position: fixed; top: 20px; right: 20px; z-index: 9999; min-width: 300px;';
    
    // 3秒后自动隐藏（除了错误信息）
    if (type !== 'danger') {
        setTimeout(() => {
            if (statusElement.parentNode) {
                statusElement.remove();
            }
        }, 3000);
    }
}

/**
 * 手动刷新汇率
 */
async function refreshExchangeRates() {
    await initializeExchangeRates();
}

/**
 * 初始化表单选项
 */
function initializeFormOptions() {
    // 初始化身份选项（固定选项，不需要动态生成）
    console.log('身份选项已预设');
    
    // 初始化资金路径选项（所有可用路径）
    initializeRouteOptions();
    
    // 平台选项将根据路径选择动态生成
    console.log('支付平台选项将根据路径动态生成');
}

/**
 * 初始化资金路径选项
 */
function initializeRouteOptions() {
    const routeSelect = document.getElementById('fundRoute');
    if (routeSelect) {
        // 保存当前选择的值
        const currentValue = routeSelect.value;
        
        // 重新生成选项
        routeSelect.innerHTML = '<option value="" disabled selected>请选择资金路径</option>';
        
        Object.entries(CONSTRAINTS.routes).forEach(([key, route]) => {
            const option = document.createElement('option');
            option.value = key;
            option.textContent = `${route.name} - ${route.description}`;
            routeSelect.appendChild(option);
        });
        
        // 恢复之前的选择（如果有的话）
        if (currentValue) {
            routeSelect.value = currentValue;
        }
        
        console.log('资金路径选项已初始化');
    }
}

/**
 * 根据选择的路径更新支付平台选项
 */
function updatePlatformOptions(selectedRoute) {
    const platformSelect = document.getElementById('platform');
    if (!platformSelect) return;
    
    if (!selectedRoute) {
        platformSelect.innerHTML = '<option value="" disabled selected>请先选择资金路径</option>';
        return;
    }
    
    // 保存当前选择的值
    const currentValue = platformSelect.value;
    
    // 过滤可用平台
    const availablePlatforms = CONSTRAINTS.platforms.filter(platform => 
        platform.allowedRoutes.includes(selectedRoute)
    );
    
    platformSelect.innerHTML = '<option value="" disabled selected>请选择支付平台</option>';
    
    availablePlatforms.forEach(platform => {
        const option = document.createElement('option');
        option.value = platform.key;
        option.textContent = platform.name;
        option.dataset.percent = platform.defaultFee.percent;
        option.dataset.fixed = platform.defaultFee.fixed;
        platformSelect.appendChild(option);
    });
    
    // 恢复之前的选择（如果仍然可用的话）
    if (currentValue && availablePlatforms.some(p => p.key === currentValue)) {
        platformSelect.value = currentValue;
    }
    
    console.log(`已更新支付平台选项，可用平台：${availablePlatforms.length}个`);
}

/**
 * 绑定表单事件
 */
function bindFormEvents() {
    // 身份选择变化
    const identitySelect = document.getElementById('identity');
    if (identitySelect) {
        identitySelect.addEventListener('change', handleIdentityChange);
    }
    
    // 资金路径选择变化
    const routeSelect = document.getElementById('fundRoute');
    if (routeSelect) {
        routeSelect.addEventListener('change', handleRouteChange);
    }
    
    // 支付平台选择变化
    const platformSelect = document.getElementById('platform');
    if (platformSelect) {
        platformSelect.addEventListener('change', handlePlatformChange);
    }
    
    // 所有输入字段变化时实时计算
    const form = document.getElementById('taxCalculatorForm');
    if (form) {
        const inputs = form.querySelectorAll('input, select');
        inputs.forEach(input => {
            input.addEventListener('change', handleInputChange);
            input.addEventListener('input', handleInputChange);
        });
    }
    
    // 税务配置事件绑定
    bindTaxConfigEvents();
    
    // 场景管理按钮
    const addScenarioBtn = document.getElementById('addScenario');
    if (addScenarioBtn) {
        addScenarioBtn.addEventListener('click', addScenario);
    }
    
    const compareBtn = document.getElementById('compareScenarios');
    if (compareBtn) {
        compareBtn.addEventListener('click', compareScenarios);
    }
    
    // 重置按钮事件绑定
    bindResetButton();
}

/**
 * 绑定重置按钮事件
 */
function bindResetButton() {
    const resetFormBtn = document.getElementById('resetFormBtn');
    if (resetFormBtn) {
        console.log('重置按钮找到，绑定事件');
        
        // 移除可能存在的旧事件监听器
        resetFormBtn.removeEventListener('click', resetForm);
        
        // 添加新的事件监听器
        resetFormBtn.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            console.log('重置按钮被点击');
            resetForm();
        });
        
        console.log('重置按钮事件绑定完成');
    } else {
        console.warn('重置按钮未找到，ID: resetFormBtn');
        
        // 延迟重试绑定
        setTimeout(() => {
            const retryBtn = document.getElementById('resetFormBtn');
            if (retryBtn) {
                console.log('延迟重试：重置按钮找到');
                retryBtn.addEventListener('click', function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    console.log('重置按钮被点击 - 延迟绑定');
                    resetForm();
                });
            } else {
                console.error('延迟重试失败：重置按钮仍未找到');
            }
        }, 1000);
    }
}

/**
 * 绑定税务配置相关事件
 */
function bindTaxConfigEvents() {
    // 个体户计税模式切换
    const assessedRadio = document.getElementById('assessedCollection');
    const auditRadio = document.getElementById('auditCollection');
    const assessedParams = document.getElementById('assessedParams');
    
    if (assessedRadio && auditRadio && assessedParams) {
        assessedRadio.addEventListener('change', function() {
            assessedParams.style.display = this.checked ? 'block' : 'none';
            triggerRealTimeCalculation();
        });
        
        auditRadio.addEventListener('change', function() {
            assessedParams.style.display = this.checked ? 'none' : 'block';
            triggerRealTimeCalculation();
        });
    }
    
    // 大陆公司企业所得税开关
    const corporateTaxSwitch = document.getElementById('enableCorporateTax');
    const corporateTaxParams = document.getElementById('corporateTaxParams');
    
    if (corporateTaxSwitch && corporateTaxParams) {
        corporateTaxSwitch.addEventListener('change', function() {
            corporateTaxParams.style.display = this.checked ? 'block' : 'none';
            triggerRealTimeCalculation();
        });
    }
    
    // 汇率自动计算和API刷新
    const usdToCnyRate = document.getElementById('usdToCnyRate');
    const usdToHkdRate = document.getElementById('usdToHkdRate');
    const hkdToCnyRate = document.getElementById('hkdToCnyRate');
    
    if (usdToCnyRate && usdToHkdRate && hkdToCnyRate) {
        function updateHkdToCnyRate() {
            const usdCny = parseFloat(usdToCnyRate.value) || 7.2;
            const usdHkd = parseFloat(usdToHkdRate.value) || 7.8;
            hkdToCnyRate.value = (usdCny / usdHkd).toFixed(4);
            triggerRealTimeCalculation();
        }
        
        usdToCnyRate.addEventListener('input', updateHkdToCnyRate);
        usdToHkdRate.addEventListener('input', updateHkdToCnyRate);
        
        // 添加汇率刷新按钮事件
        const refreshRateBtn = document.getElementById('refreshExchangeRates');
        if (refreshRateBtn) {
            refreshRateBtn.addEventListener('click', refreshExchangeRates);
        }
    }
    
    // 所有税务配置变化时触发重新计算
    const taxConfigInputs = document.querySelectorAll('#taxConfigCollapse input, #taxConfigCollapse select');
    taxConfigInputs.forEach(input => {
        input.addEventListener('change', triggerRealTimeCalculation);
        input.addEventListener('input', triggerRealTimeCalculation);
    });
}

/**
 * 处理身份选择变化
 */
function handleIdentityChange(event) {
    const selectedIdentity = event.target.value;
    console.log('身份选择变化:', selectedIdentity);
    
    // 身份变化不影响路径和平台选择，仅影响最终税务计算
    triggerRealTimeCalculation();
}

/**
 * 处理资金路径选择变化
 */
function handleRouteChange(event) {
    const selectedRoute = event.target.value;
    console.log('资金路径选择变化:', selectedRoute);
    
    // 更新支付平台选项
    updatePlatformOptions(selectedRoute);
    
    // 清空平台选择和费率
    const platformSelect = document.getElementById('platform');
    const percentInput = document.getElementById('platformPercent');
    const fixedInput = document.getElementById('platformFixed');
    
    if (platformSelect) platformSelect.value = '';
    if (percentInput) percentInput.value = '';
    if (fixedInput) fixedInput.value = '';
    
    triggerRealTimeCalculation();
}

/**
 * 处理支付平台选择变化
 */
function handlePlatformChange(event) {
    const selectedOption = event.target.selectedOptions[0];
    if (selectedOption) {
        const percentInput = document.getElementById('platformPercent');
        const fixedInput = document.getElementById('platformFixed');
        
        if (percentInput) percentInput.value = selectedOption.dataset.percent || '';
        if (fixedInput) fixedInput.value = selectedOption.dataset.fixed || '';
        
        console.log('平台费率已自动填充');
    }
    
    triggerRealTimeCalculation();
}

/**
 * 处理输入变化
 */
function handleInputChange() {
    triggerRealTimeCalculation();
}

/**
 * 触发实时计算（防抖）
 */
function triggerRealTimeCalculation() {
    // 清除之前的定时器
    if (debounceTimer) {
        clearTimeout(debounceTimer);
    }
    
    // 设置300ms防抖
    debounceTimer = setTimeout(() => {
        performRealTimeCalculation();
    }, 300);
}

/**
 * 执行实时计算
 */
async function performRealTimeCalculation() {
    try {
        const formData = getFormData();
        
        // 检查必要字段是否完整
        if (!isFormDataComplete(formData)) {
            hideResults();
            return;
        }
        
        // 执行计算
        const result = await calculateFullPipeline(formData);
        
        // 保存数据
        saveFormData();
        
    } catch (error) {
        console.error('实时计算失败:', error);
        showError('计算失败: ' + error.message);
    }
}

/**
 * 检查表单数据是否完整
 */
function isFormDataComplete(data) {
    return data.identity && 
           data.fundRoute && 
           data.platform && 
           data.grossUSD > 0 && 
           data.platformPercent >= 0 && 
           data.platformFixed >= 0 && 
           data.deductibleCNY >= 0;
}

/**
 * 获取表单数据
 */
function getFormData() {
    const form = document.getElementById('taxCalculatorForm');
    const formData = new FormData(form);
    
    return {
        identity: formData.get('identity') || '',
        fundRoute: formData.get('fundRoute') || '',
        platform: formData.get('platform') || '',
        grossUSD: parseFloat(formData.get('income')) || 0,
        platformPercent: parseFloat(formData.get('platformPercent')) || 0,
        platformFixed: parseFloat(formData.get('platformFixed')) || 0,
        deductibleCNY: parseFloat(formData.get('deductibleCosts')) || 0
    };
}

/**
 * 完整的计算流水线（使用动态配置）
 */
async function calculateFullPipeline(formData) {
    const taxConfig = getTaxConfig();
    
    // 步骤1: 计算支付平台扣费
    const platformFeeUSD = (formData.grossUSD * formData.platformPercent / 100) + formData.platformFixed;
    const netAfterPlatformUSD = formData.grossUSD - platformFeeUSD;
    
    // 步骤2: 汇率转换（使用动态汇率）
    const route = CONSTRAINTS.routes[formData.fundRoute];
    let convertedAmount, exchangeRate;
    
    if (formData.fundRoute === 'hk_company') {
        // 香港公司：USD → HKD → CNY
        const usdToHkdAmount = netAfterPlatformUSD * taxConfig.usdToHkdRate;
        convertedAmount = usdToHkdAmount * taxConfig.hkdToCnyRate;
        exchangeRate = taxConfig.usdToHkdRate * taxConfig.hkdToCnyRate;
    } else {
        // 其他路径：USD → CNY
        convertedAmount = netAfterPlatformUSD * taxConfig.usdToCnyRate;
        exchangeRate = taxConfig.usdToCnyRate;
    }
    
    // 步骤3: 计算通道费用
    const channelFee = convertedAmount * route.channelFee;
    const netAfterChannelFee = convertedAmount - channelFee;
    
    // 步骤4: 计算中间实体税（如香港公司税、美国公司税）
    let entityTaxAmount = 0;
    let netAfterEntityTax = netAfterChannelFee;
    
    if (route.entityTax) {
        entityTaxAmount = calculateEntityTax(netAfterChannelFee, route.entityTax);
        netAfterEntityTax = netAfterChannelFee - entityTaxAmount;
    }
    
    // 步骤4.5: 大陆公司企业所得税（如果启用）
    if (formData.fundRoute === 'cn_company' && taxConfig.enableCorporateTax) {
        const corporateTaxAmount = netAfterEntityTax * taxConfig.corporateTaxRate;
        entityTaxAmount += corporateTaxAmount;
        netAfterEntityTax -= corporateTaxAmount;
    }
    
    // 步骤5: 计算应税收入（扣除成本）
    const taxableIncome = Math.max(0, netAfterEntityTax - formData.deductibleCNY);
    
    // 步骤6: 计算内地个人所得税（使用新的税务引擎）
    let personalTaxResult, personalTaxAmount;
    
    if (taxableIncome <= 0) {
        // 当应税收入为0或负数时，个税为0
        personalTaxResult = { amount: 0, effectiveRate: 0, method: '免税（成本抵扣完全）' };
        personalTaxAmount = 0;
    } else {
        personalTaxResult = calculatePersonalTax(taxableIncome, formData.identity);
        personalTaxAmount = personalTaxResult.amount || personalTaxResult;
    }
    
    // 步骤7: 最终到手金额
    const finalAmount = netAfterEntityTax - personalTaxAmount;
    
    return {
        // 原始数据
        grossUSD: formData.grossUSD,
        identity: formData.identity,
        fundRoute: formData.fundRoute,
        platform: formData.platform,
        
        // 计算结果
        platformFeeUSD,
        netAfterPlatformUSD,
        convertedAmount,
        channelFee,
        netAfterChannelFee,
        entityTaxAmount,
        netAfterEntityTax,
        deductibleCNY: formData.deductibleCNY,
        taxableIncome,
        personalTaxAmount,
        finalAmount,
        
        // 汇率信息
        exchangeRate,
        taxConfig,
        
        // 税务详情
        personalTaxResult,
        
        // 有效税率
        totalTaxAmount: entityTaxAmount + personalTaxAmount,
        effectiveRate: netAfterChannelFee > 0 ? ((entityTaxAmount + personalTaxAmount) / netAfterChannelFee) * 100 : 0
    };
}

/**
 * 计算中间实体税
 */
function calculateEntityTax(income, entityTaxConfig) {
    if (!entityTaxConfig || !entityTaxConfig.rates) return 0;
    
    let totalTax = 0;
    
    entityTaxConfig.rates.forEach(bracket => {
        if (income > bracket.threshold) {
            const taxableAtThisBracket = bracket.limit ? 
                Math.min(income - bracket.threshold, bracket.limit - bracket.threshold) :
                income - bracket.threshold;
            
            totalTax += taxableAtThisBracket * bracket.rate;
        }
    });
    
    return totalTax;
}

/**
 * 计算内地个人所得税（使用新的税务引擎）
 */
function calculatePersonalTax(taxableIncome, identity) {
    // 边界条件检查
    if (taxableIncome <= 0) {
        return { 
            amount: 0, 
            effectiveRate: 0, 
            method: '免税（应税收入为0）',
            taxableIncome: 0,
            bracket: '0%'
        };
    }
    
    const taxConfig = getTaxConfig();
    
    try {
        switch (identity) {
            case 'individual':
                if (taxConfig.individualTaxMethod === 'comprehensive') {
                    return TaxEngine.calcIndividualComprehensiveTax(taxableIncome);
                } else {
                    return TaxEngine.calcLaborRemunerationTax(taxableIncome);
                }
                
            case 'selfEmployed':
                if (taxConfig.selfEmployedTaxMethod === 'audit') {
                    return TaxEngine.calcSoleProprietorProgressive(taxableIncome);
                } else {
                    const assessedRate = parseFloat(document.getElementById('assessedRate')?.value || 10) / 100;
                    const assessedDeduction = parseFloat(document.getElementById('assessedDeduction')?.value || 0);
                    const includeAdditional = document.getElementById('includeAdditionalTax')?.checked || false;
                    return TaxEngine.calcSoleProprietorAssessed(taxableIncome, assessedRate, assessedDeduction, { includeAdditional });
                }
                
            case 'personalCompany':
                return TaxEngine.calcDividendTax(taxableIncome);
                
            default:
                return { 
                    amount: 0, 
                    effectiveRate: 0, 
                    method: '未知身份类型',
                    error: 'unknown_identity'
                };
        }
    } catch (error) {
        console.error('个税计算出错:', error);
        return { 
            amount: 0, 
            effectiveRate: 0, 
            method: '计算错误',
            error: error.message
        };
    }
}

/**
 * 获取税务配置
 */
function getTaxConfig() {
    return {
        individualTaxMethod: document.querySelector('input[name="individualTaxMethod"]:checked')?.value || 'comprehensive',
        selfEmployedTaxMethod: document.querySelector('input[name="selfEmployedTaxMethod"]:checked')?.value || 'audit',
        enableCorporateTax: document.getElementById('enableCorporateTax')?.checked || false,
        corporateTaxRate: parseFloat(document.getElementById('corporateTaxRate')?.value || 25) / 100,
        isSmallMicro: document.getElementById('isSmallMicro')?.checked || false,
        usdToCnyRate: parseFloat(document.getElementById('usdToCnyRate')?.value || 7.2),
        usdToHkdRate: parseFloat(document.getElementById('usdToHkdRate')?.value || 7.8),
        hkdToCnyRate: parseFloat(document.getElementById('hkdToCnyRate')?.value || 0.92),
        taxPeriod: document.getElementById('taxPeriod')?.value || 'annual'
    };
}

/**
 * 渲染流转图（组件已移除）
 */
function renderFlowChart(formData, result) {}

/**
 * 生成简洁的流转图HTML（类似截图效果）
 */
function generateSimpleFlowChart(formData, result) {
    const route = CONSTRAINTS.routes[formData.fundRoute];
    const identity = CONSTRAINTS.identities.find(i => i.key === formData.identity);
    
    return `
        <div class="simple-flow-container">
            <!-- 流转路径标题 -->
            <div class="text-center mb-4">
                <h6 class="text-primary mb-0">资金流转路径：${identity?.name} → ${route?.name}</h6>
            </div>
            
            <!-- 流转图主体 -->
            <div class="flow-steps d-flex justify-content-between align-items-center mb-4">
                <!-- 平台费 -->
                <div class="flow-step text-center">
                    <div class="step-arrow">→</div>
                    <div class="step-label">平台费</div>
                    <div class="step-value text-danger">-$${result.platformFeeUSD.toFixed(1)}</div>
                </div>
                
                <!-- 汇率转换 -->
                <div class="flow-step text-center">
                    <div class="step-arrow">→</div>
                    <div class="step-label">汇率转换</div>
                    <div class="step-value text-info">×${result.exchangeRate.toFixed(4)}</div>
                </div>
                
                <!-- 通道费 -->
                <div class="flow-step text-center">
                    <div class="step-arrow">→</div>
                    <div class="step-label">通道费</div>
                    <div class="step-value text-warning">-¥${Math.round(result.channelFee).toLocaleString()}</div>
                </div>
            </div>
            
            <!-- 税务明细 -->
            <div class="tax-summary">
                <h6 class="mb-3">税务明细</h6>
                <div class="row">
                    <div class="col-3">
                        <div class="summary-item">
                            <div class="summary-label">可扣除成本</div>
                            <div class="summary-value text-success">¥${result.deductibleCNY.toLocaleString()}</div>
                        </div>
                    </div>
                    <div class="col-3">
                        <div class="summary-item">
                            <div class="summary-label">应税收入</div>
                            <div class="summary-value">¥${Math.round(result.taxableIncome).toLocaleString()}</div>
                        </div>
                    </div>
                    <div class="col-3">
                        <div class="summary-item">
                            <div class="summary-label">个人所得税</div>
                            <div class="summary-value text-danger">¥${Math.round(result.personalTaxAmount).toLocaleString()}</div>
                        </div>
                    </div>
                    <div class="col-3">
                        <div class="summary-item">
                            <div class="summary-label">税务方法</div>
                            <div class="summary-value">${result.personalTaxResult.method || '综合所得'}</div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        
        <style>
        .simple-flow-container {
            padding: 20px;
            background: white;
            border-radius: 8px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
        }
        
        .flow-steps {
            padding: 20px 0;
            border-bottom: 1px solid #e9ecef;
        }
        
        .flow-step {
            flex: 1;
            position: relative;
        }
        
        .step-arrow {
            font-size: 24px;
            color: #007bff;
            margin-bottom: 8px;
        }
        
        .step-label {
            font-size: 14px;
            color: #6c757d;
            margin-bottom: 4px;
        }
        
        .step-value {
            font-size: 16px;
            font-weight: bold;
        }
        
        .tax-summary {
            padding-top: 20px;
        }
        
        .summary-item {
            text-align: center;
            padding: 10px;
        }
        
        .summary-label {
            font-size: 12px;
            color: #6c757d;
            margin-bottom: 4px;
        }
        
        .summary-value {
            font-size: 16px;
            font-weight: bold;
        }
        
        @media (max-width: 768px) {
            .flow-steps {
                flex-direction: column;
            }
            
            .flow-step {
                margin-bottom: 15px;
            }
            
            .step-arrow {
                transform: rotate(90deg);
            }
        }
        </style>
    `;
}

/**
 * 生成流转图数据
 */
function generateFlowChartData(formData, result) {
    const nodes = [];
    const links = [];
    
    // 节点定义
    nodes.push({ name: '总收入', description: `USD $${result.grossUSD.toLocaleString()}` });
    nodes.push({ name: '平台扣费后', description: `USD $${result.netAfterPlatformUSD.toLocaleString()}` });
    nodes.push({ name: '汇率转换后', description: `CNY ¥${result.convertedAmount.toLocaleString()}` });
    nodes.push({ name: '通道费后', description: `CNY ¥${result.netAfterChannelFee.toLocaleString()}` });
    
    if (result.entityTaxAmount > 0) {
        nodes.push({ name: '中间实体税后', description: `CNY ¥${result.netAfterEntityTax.toLocaleString()}` });
    }
    
    nodes.push({ name: '扣除成本后', description: `CNY ¥${result.taxableIncome.toLocaleString()}` });
    nodes.push({ name: '个税后', description: `CNY ¥${result.finalAmount.toLocaleString()}` });
    
    // 连接定义
    links.push({
        source: '总收入',
        target: '平台扣费后',
        value: result.netAfterPlatformUSD,
        name: '平台费用',
        amount: result.platformFeeUSD,
        rate: `${formData.platformPercent}% + $${formData.platformFixed}`
    });
    
    links.push({
        source: '平台扣费后',
        target: '汇率转换后',
        value: result.convertedAmount,
        name: '汇率转换',
        amount: result.convertedAmount,
        rate: `1 USD = ${result.exchangeRate.toFixed(4)} CNY`
    });
    
    links.push({
        source: '汇率转换后',
        target: '通道费后',
        value: result.netAfterChannelFee,
        name: '通道费用',
        amount: result.channelFee,
        rate: `${(CONSTRAINTS.routes[formData.fundRoute].channelFee * 100).toFixed(1)}%`
    });
    
    if (result.entityTaxAmount > 0) {
        links.push({
            source: '通道费后',
            target: '中间实体税后',
            value: result.netAfterEntityTax,
            name: '中间实体税',
            amount: result.entityTaxAmount,
            rate: '详见配置'
        });
        
        links.push({
            source: '中间实体税后',
            target: '扣除成本后',
            value: result.taxableIncome,
            name: '成本扣除',
            amount: formData.deductibleCNY,
            rate: '固定成本'
        });
    } else {
        links.push({
            source: '通道费后',
            target: '扣除成本后',
            value: result.taxableIncome,
            name: '成本扣除',
            amount: formData.deductibleCNY,
            rate: '固定成本'
        });
    }
    
    links.push({
        source: '扣除成本后',
        target: '个税后',
        value: result.finalAmount,
        name: '个人所得税',
        amount: result.personalTaxAmount,
        rate: `${result.personalTaxResult.effectiveRate?.toFixed(2) || 0}%`
    });
    
    return { nodes, links };
}

/**
 * 显示详细结果
 */
function displayDetailedResults(result) {
    const container = document.getElementById('detailedResults');
    if (!container) return;
    
    const html = `
        <div class="row">
            <div class="col-md-6">
                <h5>收入流转</h5>
                <table class="table table-sm">
                    <tr><td>总收入 (USD)</td><td>$${result.grossUSD.toLocaleString()}</td></tr>
                    <tr><td>平台费用 (USD)</td><td class="text-danger">-$${result.platformFeeUSD.toLocaleString()}</td></tr>
                    <tr><td>平台费后 (USD)</td><td>$${result.netAfterPlatformUSD.toLocaleString()}</td></tr>
                    <tr><td>汇率转换 (CNY)</td><td>¥${result.convertedAmount.toLocaleString()}</td></tr>
                    <tr><td>通道费用 (CNY)</td><td class="text-danger">-¥${result.channelFee.toLocaleString()}</td></tr>
                    <tr><td>通道费后 (CNY)</td><td>¥${result.netAfterChannelFee.toLocaleString()}</td></tr>
                    ${result.entityTaxAmount > 0 ? `<tr><td>中间实体税 (CNY)</td><td class="text-danger">-¥${result.entityTaxAmount.toLocaleString()}</td></tr>` : ''}
                    ${result.entityTaxAmount > 0 ? `<tr><td>实体税后 (CNY)</td><td>¥${result.netAfterEntityTax.toLocaleString()}</td></tr>` : ''}
                </table>
            </div>
            <div class="col-md-6">
                <h5>税务计算</h5>
                <table class="table table-sm">
                    <tr><td>可扣除成本 (CNY)</td><td class="text-success">-¥${result.deductibleCNY.toLocaleString()}</td></tr>
                    <tr><td>应税收入 (CNY)</td><td>¥${result.taxableIncome.toLocaleString()}</td></tr>
                    <tr><td>个人所得税 (CNY)</td><td class="text-danger">-¥${result.personalTaxAmount.toLocaleString()}</td></tr>
                    <tr><td><strong>最终到手 (CNY)</strong></td><td class="text-primary"><strong>¥${result.finalAmount.toLocaleString()}</strong></td></tr>
                    <tr><td>综合税率</td><td>${result.effectiveRate.toFixed(2)}%</td></tr>
                    <tr><td>税务方法</td><td>${result.personalTaxResult.method || '未知'}</td></tr>
                </table>
            </div>
        </div>
    `;
    
    container.innerHTML = html;
}

/**
 * 显示结果区域（组件已移除）
 */
function showResults() {}

/**
 * 隐藏结果区域
 */
function hideResults() {
    const flowChartSection = document.getElementById('flowChartSection');
    if (flowChartSection) {
        flowChartSection.style.display = 'none';
        const container = document.getElementById('flowChart');
        if (container) container.innerHTML = '';
        console.log('流转图区域已隐藏');
    } else {
        console.error('流转图区域未找到，ID: flowChartSection');
    }
}

/**
 * 显示错误信息
 */
function showError(message) {
    const errorContainer = document.getElementById('errorContainer');
    if (errorContainer) {
        errorContainer.innerHTML = `
            <div class="alert alert-danger alert-dismissible fade show" role="alert">
                <strong>错误:</strong> ${message}
                <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
            </div>
        `;
        errorContainer.style.display = 'block';
    }
}

/**
 * 重置表单
 */
function resetForm() {
    console.log('开始重置表单...');
    
    // 显示确认对话框
    if (!confirm('确定要重置所有设置吗？这将清空当前的所有输入和缓存数据。')) {
        console.log('用户取消重置');
        return;
    }
    
    try {
        const form = document.getElementById('taxCalculatorForm');
        if (form) {
            // 重置表单字段
            form.reset();
            console.log('表单字段已重置');
            
            // 清除所有输入字段的值
            const inputs = form.querySelectorAll('input[type="number"], input[type="text"]');
            inputs.forEach(input => {
                input.value = '';
            });
            
            // 重置所有选择框到默认状态
            const selects = form.querySelectorAll('select');
            selects.forEach(select => {
                select.selectedIndex = 0;
            });
            
            // 重置单选按钮到默认状态
            const comprehensiveRadio = document.getElementById('comprehensiveIncome');
            const auditRadio = document.getElementById('auditCollection');
            if (comprehensiveRadio) comprehensiveRadio.checked = true;
            if (auditRadio) auditRadio.checked = true;
            
            // 重置复选框
            const checkboxes = form.querySelectorAll('input[type="checkbox"]');
            checkboxes.forEach(checkbox => {
                checkbox.checked = false;
            });
            
            // 重新初始化选项
            resetSelectOptions();
            
            // 重置汇率到默认值
            const usdToCnyInput = document.getElementById('usdToCnyRate');
            const usdToHkdInput = document.getElementById('usdToHkdRate');
            const hkdToCnyInput = document.getElementById('hkdToCnyRate');
            if (usdToCnyInput) usdToCnyInput.value = '7.2';
            if (usdToHkdInput) usdToHkdInput.value = '7.8';
            if (hkdToCnyInput) hkdToCnyInput.value = '0.92';
            
            // 隐藏结果区域
            hideResults();
            
            // 清除图表
            if (currentChart) {
                currentChart.dispose();
                currentChart = null;
            }
            
            // 清除所有缓存数据
            localStorage.removeItem('taxCalculatorFormData');
            
            // 重置场景数据
            currentScenarios = [];
            updateScenariosList();
            
            // 清除防抖定时器
            if (debounceTimer) {
                clearTimeout(debounceTimer);
                debounceTimer = null;
            }
            
            console.log('表单重置完成');
            
            // 显示成功提示
            showSuccessMessage('表单已重置，所有输入和缓存数据已清空');
            
        } else {
            console.error('未找到表单元素');
        }
    } catch (error) {
        console.error('重置表单时出错:', error);
        showError('重置失败: ' + error.message);
    }
}

/**
 * 重置选择框选项
 */
function resetSelectOptions() {
    console.log('重置选择框选项...');
    
    // 重新初始化资金路径选项
    initializeRouteOptions();
    
    // 重置支付平台选项到初始状态
    const platformSelect = document.getElementById('platform');
    if (platformSelect) {
        platformSelect.innerHTML = '<option value="" disabled selected>请先选择资金路径</option>';
        console.log('支付平台选项已重置');
    }
    
    // 重置其他动态字段
    const percentInput = document.getElementById('platformPercent');
    const fixedInput = document.getElementById('platformFixed');
    
    if (percentInput) percentInput.value = '';
    if (fixedInput) fixedInput.value = '';
    
    console.log('选择框选项重置完成');
}

/**
 * 显示成功消息
 */
function showSuccessMessage(message) {
    const container = document.getElementById('errorContainer') || document.body;
    const alertDiv = document.createElement('div');
    alertDiv.className = 'alert alert-success alert-dismissible fade show';
    alertDiv.style.cssText = 'position: fixed; top: 20px; right: 20px; z-index: 9999; min-width: 300px;';
    alertDiv.innerHTML = `
        ${message}
        <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
    `;
    
    container.appendChild(alertDiv);
    
    // 3秒后自动移除
    setTimeout(() => {
        if (alertDiv.parentNode) {
            alertDiv.remove();
        }
    }, 3000);
}

/**
 * 保存表单数据到本地存储
 */
function saveFormData() {
    try {
        const formData = getFormData();
        localStorage.setItem('taxCalculatorFormData', JSON.stringify(formData));
    } catch (error) {
        console.warn('保存表单数据失败:', error);
    }
}

/**
 * 从本地存储恢复表单数据
 */
function restoreFormData() {
    try {
        const savedData = localStorage.getItem('taxCalculatorFormData');
        if (savedData) {
            const formData = JSON.parse(savedData);
            
            // 恢复表单字段
            Object.entries(formData).forEach(([key, value]) => {
                const element = document.querySelector(`[name="${key}"], #${key}`);
                if (element && value !== null && value !== undefined && value !== '') {
                    element.value = value;
                }
            });
            
            // 触发相关事件以更新依赖选项
            const routeSelect = document.getElementById('fundRoute');
            if (routeSelect && routeSelect.value) {
                updatePlatformOptions(routeSelect.value);
                
                // 恢复平台选择
                const platformSelect = document.getElementById('platform');
                if (platformSelect && formData.platform) {
                    platformSelect.value = formData.platform;
                    
                    // 触发平台变化事件以填充费率
                    const event = new Event('change');
                    platformSelect.dispatchEvent(event);
                }
            }
            
            console.log('表单数据已恢复');
        }
    } catch (error) {
        console.warn('恢复表单数据失败:', error);
    }
}

/**
 * 场景管理功能
 */
function addScenario() {
    const formData = getFormData();
    
    if (!isFormDataComplete(formData)) {
        showError('请先完成表单填写');
        return;
    }
    
    const scenarioName = prompt('请输入场景名称:');
    if (!scenarioName) return;
    
    const scenario = {
        id: Date.now(),
        name: scenarioName,
        data: formData,
        createdAt: new Date()
    };
    
    currentScenarios.push(scenario);
    updateScenariosList();
    
    showSuccessMessage(`场景 "${scenarioName}" 已保存`);
}

/**
 * 更新场景列表
 */
function updateScenariosList() {
    const container = document.getElementById('scenariosList');
    if (!container) return;
    
    if (currentScenarios.length === 0) {
        container.innerHTML = '<p class="text-muted">暂无保存的场景</p>';
        return;
    }
    
    const html = currentScenarios.map(scenario => `
        <div class="card mb-2">
            <div class="card-body py-2">
                <div class="d-flex justify-content-between align-items-center">
                    <div>
                        <strong>${scenario.name}</strong>
                        <small class="text-muted d-block">
                            ${scenario.data.identity} | ${CONSTRAINTS.routes[scenario.data.fundRoute]?.name} | ${scenario.data.platform}
                        </small>
                    </div>
                    <div>
                        <button class="btn btn-sm btn-outline-primary me-1" onclick="loadScenario(${scenario.id})">加载</button>
                        <button class="btn btn-sm btn-outline-danger" onclick="deleteScenario(${scenario.id})">删除</button>
                    </div>
                </div>
            </div>
        </div>
    `).join('');
    
    container.innerHTML = html;
}

/**
 * 加载场景
 */
function loadScenario(scenarioId) {
    const scenario = currentScenarios.find(s => s.id === scenarioId);
    if (!scenario) return;
    
    // 填充表单
    Object.entries(scenario.data).forEach(([key, value]) => {
        const element = document.querySelector(`[name="${key}"], #${key}`);
        if (element) {
            element.value = value;
        }
    });
    
    // 更新依赖选项
    updatePlatformOptions(scenario.data.fundRoute);
    
    // 触发计算
    triggerRealTimeCalculation();
    
    showSuccessMessage(`场景 "${scenario.name}" 已加载`);
}

/**
 * 删除场景
 */
function deleteScenario(scenarioId) {
    currentScenarios = currentScenarios.filter(s => s.id !== scenarioId);
    updateScenariosList();
    showSuccessMessage('场景已删除');
}

/**
 * 场景对比功能
 */
function compareScenarios() {
    if (currentScenarios.length < 2) {
        showError('至少需要2个场景才能进行对比');
        return;
    }
    
    // 这里可以实现场景对比的详细逻辑
    showSuccessMessage('场景对比功能开发中...');
}

// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', function() {
    console.log('DOM加载完成，开始初始化应用...');
    initApp();
    
    // 立即绑定重置按钮 - 简化版本
    const resetBtn = document.getElementById('resetFormBtn');
    if (resetBtn) {
        console.log('重置按钮找到，绑定点击事件');
        
        // 简单的点击事件绑定
        resetBtn.addEventListener('click', function() {
            console.log('重置按钮被点击！');
            
            // 直接重置，不显示确认弹窗
            const form = document.getElementById('taxCalculatorForm');
            if (form) {
                form.reset();
                
                // 清除localStorage
                localStorage.removeItem('taxCalculatorFormData');
                
                // 重置选择框
                const selects = form.querySelectorAll('select');
                selects.forEach(select => {
                    select.selectedIndex = 0;
                });
                
                // 清空输入框
                const inputs = form.querySelectorAll('input[type="number"], input[type="text"]');
                inputs.forEach(input => {
                    input.value = '';
                });
                
                // 重置汇率
                const usdToCnyInput = document.getElementById('usdToCnyRate');
                const usdToHkdInput = document.getElementById('usdToHkdRate');
                const hkdToCnyInput = document.getElementById('hkdToCnyRate');
                if (usdToCnyInput) usdToCnyInput.value = '7.2';
                if (usdToHkdInput) usdToHkdInput.value = '7.8';
                if (hkdToCnyInput) hkdToCnyInput.value = '0.92';
                
                // 重新初始化资金路径选项
                initializeRouteOptions();
                
                // 重置支付平台选项
                const platformSelect = document.getElementById('platform');
                if (platformSelect) {
                    platformSelect.innerHTML = '<option value="" disabled selected>请先选择资金路径</option>';
                }
                
                console.log('表单重置完成');
            }
        });
        
        console.log('重置按钮事件绑定完成');
    } else {
        console.error('重置按钮未找到，ID: resetFormBtn');
        
        // 延迟重试
        setTimeout(() => {
            const retryBtn = document.getElementById('resetFormBtn');
            if (retryBtn) {
                console.log('延迟重试成功，绑定重置按钮');
                retryBtn.addEventListener('click', function() {
                    alert('重置按钮工作正常（延迟绑定）！');
                });
            } else {
                console.error('延迟重试失败，重置按钮仍未找到');
            }
        }, 2000);
    }
});

// 导出主要函数供全局使用
window.resetForm = resetForm;
window.addScenario = addScenario;
window.loadScenario = loadScenario;
window.deleteScenario = deleteScenario;
window.compareScenarios = compareScenarios;
window.refreshExchangeRates = refreshExchangeRates;
