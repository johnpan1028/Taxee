/**
 * 汇率API模块 - 支持从多个外部API获取实时汇率
 * 支持备用API和缓存机制
 */

const ExchangeRateAPI = {
    // 缓存配置
    cache: {
        data: null,
        timestamp: null,
        duration: 10 * 60 * 1000 // 10分钟缓存
    },
    
    // API配置（按优先级排序）
    apis: [
        {
            name: 'exchangerate-api',
            url: 'https://api.exchangerate-api.com/v4/latest/USD',
            parseResponse: (data) => ({
                usdToCny: data.rates.CNY,
                usdToHkd: data.rates.HKD,
                hkdToCny: data.rates.CNY / data.rates.HKD
            })
        },
        {
            name: 'fixer',
            url: 'https://api.fixer.io/latest?base=USD&symbols=CNY,HKD',
            parseResponse: (data) => ({
                usdToCny: data.rates.CNY,
                usdToHkd: data.rates.HKD,
                hkdToCny: data.rates.CNY / data.rates.HKD
            })
        },
        {
            name: 'currencyapi',
            url: 'https://api.currencyapi.com/v3/latest?apikey=YOUR_API_KEY&currencies=CNY,HKD&base_currency=USD',
            parseResponse: (data) => ({
                usdToCny: data.data.CNY.value,
                usdToHkd: data.data.HKD.value,
                hkdToCny: data.data.CNY.value / data.data.HKD.value
            })
        }
    ],
    
    // 默认汇率（API失败时使用）
    defaultRates: {
        usdToCny: 7.2,
        usdToHkd: 7.8,
        hkdToCny: 0.923
    },
    
    /**
     * 获取实时汇率
     * @param {boolean} forceRefresh - 是否强制刷新缓存
     * @returns {Promise<Object>} 汇率对象
     */
    async getRates(forceRefresh = false) {
        // 检查缓存
        if (!forceRefresh && this.isCacheValid()) {
            console.log('使用缓存的汇率数据');
            return this.cache.data;
        }
        
        // 尝试从API获取
        for (const api of this.apis) {
            try {
                console.log(`尝试从 ${api.name} 获取汇率...`);
                const rates = await this.fetchFromAPI(api);
                
                if (rates && this.validateRates(rates)) {
                    // 更新缓存
                    this.updateCache(rates);
                    console.log(`成功从 ${api.name} 获取汇率:`, rates);
                    return rates;
                }
            } catch (error) {
                console.warn(`从 ${api.name} 获取汇率失败:`, error.message);
                continue;
            }
        }
        
        // 所有API都失败，使用默认汇率
        console.warn('所有汇率API都失败，使用默认汇率');
        return this.defaultRates;
    },
    
    /**
     * 从单个API获取汇率
     */
    async fetchFromAPI(api) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000); // 5秒超时
        
        try {
            const response = await fetch(api.url, {
                signal: controller.signal,
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'TaxCalculator/1.0'
                }
            });
            
            clearTimeout(timeoutId);
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            
            const data = await response.json();
            return api.parseResponse(data);
            
        } catch (error) {
            clearTimeout(timeoutId);
            throw error;
        }
    },
    
    /**
     * 验证汇率数据的合理性
     */
    validateRates(rates) {
        const { usdToCny, usdToHkd, hkdToCny } = rates;
        
        // 基本数值检查
        if (!usdToCny || !usdToHkd || !hkdToCny) return false;
        if (usdToCny <= 0 || usdToHkd <= 0 || hkdToCny <= 0) return false;
        
        // 合理性检查（基于历史范围）
        if (usdToCny < 6 || usdToCny > 8) return false; // USD/CNY 通常在6-8之间
        if (usdToHkd < 7 || usdToHkd > 8.5) return false; // USD/HKD 通常在7-8.5之间
        if (hkdToCny < 0.8 || hkdToCny > 1.2) return false; // HKD/CNY 通常在0.8-1.2之间
        
        return true;
    },
    
    /**
     * 检查缓存是否有效
     */
    isCacheValid() {
        if (!this.cache.data || !this.cache.timestamp) return false;
        return (Date.now() - this.cache.timestamp) < this.cache.duration;
    },
    
    /**
     * 更新缓存
     */
    updateCache(rates) {
        this.cache.data = { ...rates };
        this.cache.timestamp = Date.now();
    },
    
    /**
     * 清除缓存
     */
    clearCache() {
        this.cache.data = null;
        this.cache.timestamp = null;
    },
    
    /**
     * 获取汇率更新时间
     */
    getLastUpdateTime() {
        if (!this.cache.timestamp) return null;
        return new Date(this.cache.timestamp);
    },
    
    /**
     * 手动设置汇率（用于测试或离线模式）
     */
    setManualRates(rates) {
        if (this.validateRates(rates)) {
            this.updateCache(rates);
            return true;
        }
        return false;
    },
    
    /**
     * 获取汇率状态信息
     */
    getStatus() {
        return {
            hasCachedData: !!this.cache.data,
            lastUpdate: this.getLastUpdateTime(),
            cacheValid: this.isCacheValid(),
            currentRates: this.cache.data || this.defaultRates
        };
    }
};

// 导出到全局作用域
if (typeof window !== 'undefined') {
    window.ExchangeRateAPI = ExchangeRateAPI;
}

// Node.js环境支持
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ExchangeRateAPI;
}