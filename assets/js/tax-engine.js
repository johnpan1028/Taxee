/**
 * 税务计算引擎 - 实现真实的中国税法计算逻辑
 * 支持：综合所得税、劳务报酬税、个体户经营所得税、分红税等
 */

const TaxEngine = {
    
    /**
     * 计算个人综合所得税（年度汇算清缴）
     * 适用税率：3%, 10%, 20%, 25%, 30%, 35%, 45%
     */
    calcIndividualComprehensiveTax(annualIncome) {
        if (annualIncome <= 0) return { amount: 0, effectiveRate: 0, method: '综合所得' };
        
        // 基本减除费用：60,000元/年
        const basicDeduction = 60000;
        const taxableIncome = Math.max(0, annualIncome - basicDeduction);
        
        if (taxableIncome <= 0) return { amount: 0, effectiveRate: 0, method: '综合所得' };
        
        // 综合所得税率表（年度）
        const brackets = [
            { min: 0, max: 36000, rate: 0.03, quickDeduction: 0 },
            { min: 36000, max: 144000, rate: 0.10, quickDeduction: 2520 },
            { min: 144000, max: 300000, rate: 0.20, quickDeduction: 16920 },
            { min: 300000, max: 420000, rate: 0.25, quickDeduction: 31920 },
            { min: 420000, max: 660000, rate: 0.30, quickDeduction: 52920 },
            { min: 660000, max: 960000, rate: 0.35, quickDeduction: 85920 },
            { min: 960000, max: Infinity, rate: 0.45, quickDeduction: 181920 }
        ];
        
        // 找到适用税率档
        const bracket = brackets.find(b => taxableIncome > b.min && taxableIncome <= b.max);
        
        // 计算应纳税额
        const taxAmount = taxableIncome * bracket.rate - bracket.quickDeduction;
        // 有效税率 = 实际税额 / 原始收入（扣除基本减除费用前）
        const effectiveRate = annualIncome > 0 ? (taxAmount / annualIncome) * 100 : 0;
        
        return {
            amount: Math.max(0, taxAmount),
            effectiveRate: effectiveRate,
            method: '综合所得',
            bracket: `${(bracket.rate * 100)}%`,
            taxableIncome: taxableIncome,
            basicDeduction: basicDeduction
        };
    },
    
    /**
     * 计算劳务报酬所得税（单次收入）
     * 预扣预缴税率：20%, 30%, 40%
     */
    calcLaborRemunerationTax(singleIncome) {
        if (singleIncome <= 0) return { amount: 0, effectiveRate: 0, method: '劳务报酬' };
        
        // 劳务报酬减除费用
        let deduction = 0;
        if (singleIncome <= 4000) {
            deduction = 800; // 减除800元
        } else {
            deduction = singleIncome * 0.2; // 减除20%
        }
        
        const taxableIncome = Math.max(0, singleIncome - deduction);
        
        if (taxableIncome <= 0) return { amount: 0, effectiveRate: 0, method: '劳务报酬' };
        
        // 劳务报酬预扣率
        let rate = 0.20; // 基础税率20%
        let quickDeduction = 0;
        
        if (taxableIncome > 20000 && taxableIncome <= 50000) {
            rate = 0.30;
            quickDeduction = 2000;
        } else if (taxableIncome > 50000) {
            rate = 0.40;
            quickDeduction = 7000;
        }
        
        const taxAmount = taxableIncome * rate - quickDeduction;
        // 有效税率 = 实际税额 / 原始收入
        const effectiveRate = singleIncome > 0 ? (taxAmount / singleIncome) * 100 : 0;
        
        return {
            amount: Math.max(0, taxAmount),
            effectiveRate: effectiveRate,
            method: '劳务报酬',
            bracket: `${(rate * 100)}%`,
            taxableIncome: taxableIncome,
            deduction: deduction
        };
    },
    
    /**
     * 计算个体户经营所得税（查账征收）
     * 适用税率：5%, 10%, 20%, 30%, 35%
     */
    calcSoleProprietorProgressive(annualIncome) {
        if (annualIncome <= 0) return { amount: 0, effectiveRate: 0, method: '个体户查账征收' };
        
        // 经营所得基本减除费用：60,000元/年
        const basicDeduction = 60000;
        const taxableIncome = Math.max(0, annualIncome - basicDeduction);
        
        if (taxableIncome <= 0) return { amount: 0, effectiveRate: 0, method: '个体户查账征收' };
        
        // 经营所得税率表
        const brackets = [
            { min: 0, max: 30000, rate: 0.05, quickDeduction: 0 },
            { min: 30000, max: 90000, rate: 0.10, quickDeduction: 1500 },
            { min: 90000, max: 300000, rate: 0.20, quickDeduction: 10500 },
            { min: 300000, max: 500000, rate: 0.30, quickDeduction: 40500 },
            { min: 500000, max: Infinity, rate: 0.35, quickDeduction: 65500 }
        ];
        
        // 找到适用税率档
        const bracket = brackets.find(b => taxableIncome > b.min && taxableIncome <= b.max);
        
        // 计算应纳税额
        const taxAmount = taxableIncome * bracket.rate - bracket.quickDeduction;
        const effectiveRate = annualIncome > 0 ? (taxAmount / annualIncome) * 100 : 0;
        
        return {
            amount: Math.max(0, taxAmount),
            effectiveRate: effectiveRate,
            method: '个体户查账征收',
            bracket: `${(bracket.rate * 100)}%`,
            taxableIncome: taxableIncome,
            basicDeduction: basicDeduction
        };
    },
    
    /**
     * 计算个体户核定征收
     * 应纳税所得额 = 收入总额 × 应税所得率
     */
    calcSoleProprietorAssessed(totalIncome, assessedRate = 0.10, fixedDeduction = 0, options = {}) {
        if (totalIncome <= 0) return { amount: 0, effectiveRate: 0, method: '个体户核定征收' };
        
        // 计算应税所得额
        const assessedIncome = totalIncome * assessedRate - fixedDeduction;
        const taxableIncome = Math.max(0, assessedIncome);
        
        if (taxableIncome <= 0) return { amount: 0, effectiveRate: 0, method: '个体户核定征收' };
        
        // 基本减除费用：60,000元/年
        const basicDeduction = 60000;
        const finalTaxableIncome = Math.max(0, taxableIncome - basicDeduction);
        
        if (finalTaxableIncome <= 0) return { amount: 0, effectiveRate: 0, method: '个体户核定征收' };
        
        // 使用经营所得税率表计算
        const progressiveResult = this.calcSoleProprietorProgressive(taxableIncome + basicDeduction);
        let taxAmount = progressiveResult.amount;
        
        // 如果包含附加税费（城建税、教育费附加等）
        if (options.includeAdditional) {
            const additionalTaxRate = 0.12; // 约12%的附加税费
            taxAmount *= (1 + additionalTaxRate);
        }
        
        const effectiveRate = totalIncome > 0 ? (taxAmount / totalIncome) * 100 : 0;
        
        return {
            amount: Math.max(0, taxAmount),
            effectiveRate: effectiveRate,
            method: '个体户核定征收',
            assessedRate: assessedRate * 100,
            assessedIncome: assessedIncome,
            taxableIncome: finalTaxableIncome,
            basicDeduction: basicDeduction,
            includeAdditional: options.includeAdditional || false
        };
    },
    
    /**
     * 计算股息红利个人所得税
     * 税率：20%（固定）
     */
    calcDividendTax(dividendIncome) {
        if (dividendIncome <= 0) return { amount: 0, effectiveRate: 0, method: '股息红利' };
        
        const taxRate = 0.20; // 20%固定税率
        const taxAmount = dividendIncome * taxRate;
        const effectiveRate = 20; // 固定20%
        
        return {
            amount: taxAmount,
            effectiveRate: effectiveRate,
            method: '股息红利',
            bracket: '20%',
            taxableIncome: dividendIncome
        };
    },
    
    /**
     * 计算香港利得税
     * 两级制：首200万港币8.25%，超过部分16.5%
     */
    calcHongKongProfitsTax(profitHKD) {
        if (profitHKD <= 0) return { amount: 0, effectiveRate: 0, method: '香港利得税' };
        
        const firstTierLimit = 2000000; // 200万港币
        const firstTierRate = 0.0825; // 8.25%
        const secondTierRate = 0.165; // 16.5%
        
        let taxAmount = 0;
        
        if (profitHKD <= firstTierLimit) {
            // 全部适用8.25%
            taxAmount = profitHKD * firstTierRate;
        } else {
            // 分段计算
            taxAmount = firstTierLimit * firstTierRate + (profitHKD - firstTierLimit) * secondTierRate;
        }
        
        const effectiveRate = profitHKD > 0 ? (taxAmount / profitHKD) * 100 : 0;
        
        return {
            amount: taxAmount,
            effectiveRate: effectiveRate,
            method: '香港利得税',
            firstTierTax: Math.min(profitHKD, firstTierLimit) * firstTierRate,
            secondTierTax: Math.max(0, profitHKD - firstTierLimit) * secondTierRate
        };
    },
    
    /**
     * 计算美国公司税
     * 联邦税21% + 州税（平均约3-5%）
     */
    calcUSCorporateTax(profitUSD, stateTaxRate = 0.03) {
        if (profitUSD <= 0) return { amount: 0, effectiveRate: 0, method: '美国公司税' };
        
        const federalRate = 0.21; // 21%联邦税
        const federalTax = profitUSD * federalRate;
        const stateTax = profitUSD * stateTaxRate;
        const totalTax = federalTax + stateTax;
        
        const effectiveRate = profitUSD > 0 ? (totalTax / profitUSD) * 100 : 0;
        
        return {
            amount: totalTax,
            effectiveRate: effectiveRate,
            method: '美国公司税',
            federalTax: federalTax,
            stateTax: stateTax,
            federalRate: federalRate * 100,
            stateRate: stateTaxRate * 100
        };
    },
    
    /**
     * 计算中国企业所得税
     * 一般税率25%，小微企业优惠税率
     */
    calcChineseCorporateTax(profitCNY, isSmallMicro = false) {
        if (profitCNY <= 0) return { amount: 0, effectiveRate: 0, method: '企业所得税' };
        
        let effectiveRate = 0.25; // 一般税率25%
        
        if (isSmallMicro) {
            // 小微企业优惠政策
            if (profitCNY <= 1000000) {
                effectiveRate = 0.025; // 2.5%
            } else if (profitCNY <= 3000000) {
                // 分段计算：100万以内2.5%，100-300万10%
                const firstTierTax = 1000000 * 0.025;
                const secondTierTax = (profitCNY - 1000000) * 0.10;
                const totalTax = firstTierTax + secondTierTax;
                
                return {
                    amount: totalTax,
                    effectiveRate: (totalTax / profitCNY) * 100,
                    method: '企业所得税（小微优惠）',
                    firstTierTax: firstTierTax,
                    secondTierTax: secondTierTax
                };
            } else {
                effectiveRate = 0.25; // 超过300万按一般税率
            }
        }
        
        const taxAmount = profitCNY * effectiveRate;
        
        return {
            amount: taxAmount,
            effectiveRate: effectiveRate * 100,
            method: isSmallMicro ? '企业所得税（小微优惠）' : '企业所得税',
            taxRate: effectiveRate * 100
        };
    }
};

// 导出到全局作用域
if (typeof window !== 'undefined') {
    window.TaxEngine = TaxEngine;
}

// Node.js环境支持
if (typeof module !== 'undefined' && module.exports) {
    module.exports = TaxEngine;
}