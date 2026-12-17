//Currency Exchange Prediction Front
//Works with Spring Boot /api/currency/{pair} and /api/forecast/{pair}.
'use strict';
let chart = null;
let forecastChart = null;
let latest = null;
let latestPredictions = [];
let watchlist = [];
const el = (id) => document.getElementById(id);
function formatRate(value) {
    if (value === null || value === undefined || value === '') {
        return 'Data unavailable';
    }
    const number = Number(value);
    if(!Number.isFinite(number)) {
        return 'Data unavailable';
    }
    const digits = latest?.currency === 'JPY' ? 2 : 4; // yen rates use 2 decimals
    return number.toLocaleString('en-US', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits
    });
}
function errorMessage(data, fallback) {
    return data?.detail || data?.message || data?.error || fallback;
}
function readWatchlist() {
    try {
        const saved = JSON.parse(localStorage.getItem('currency-watchlist') || '[]');
        watchlist = Array.isArray(saved) ? saved.filter((item) => typeof item === 'string') : [];
    } catch (error) {
        console.warn('Watchlist storage unavailable', error);
        watchlist = [];
    }
}
function saveWatchlist() {
    try {
        localStorage.setItem('currency-watchlist', JSON.stringify(watchlist));
    } catch (error) {
        console.warn('Watchlist could not be saved', error); }
}
function renderWatchlist() {
    const container = el('watchlist');
    container.replaceChildren();
    if (watchlist.length === 0) {
        container.textContent = 'No currency pairs saved yet.';
        return;}
    for (const pair of watchlist) {
        const row = document.createElement('div');
        row.className = 'watch-entry';
        const open = document.createElement('button');
        open.type = 'button';
        open.textContent = pair + '↗';
        open.addEventListener('click', () => {
            el('symbol').value = pair; // function
            setView('analysis');
            loadRates();
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'remove-stock';
        remove.textContent = 'Remove ' + pair;
        remove.addEventListener('click', () => {
            watchlist = watchlist.filter((item) => item !== pair);
            saveWatchlist();
            renderWatchlist();
        });
        row.append(open, remove);
        container.append(row);
    }
}
function setView(view) {
    const views = {
        overview: ['searchPanel', 'metricsPanel', 'analysisPanel', 'advisorPanel', 'forecastPanel', 'watchPanel'],
        analysis: ['searchPanel', 'metricsPanel', 'analysisPanel', 'forecastPanel', 'advisorPanel'],
        watchlist: ['watchPanel'],
        forecast: ['searchPanel', 'metricsPanel', 'forecastPanel'],
        advisor: ['searchPanel', 'metricsPanel', 'advisorPanel']
    };
    const headings = {
        overview: ['MARKET INTELLIGENCE / OVERVIEW', 'Exchange Dashboard'],
        analysis: ['MARKET INTELLIGENCE / ANALYSIS', 'Currency Analysis'],
        watchlist: ['MARKET INTELLIGENCE / WATCHLIST', 'Your Watchlist'],
        forecast: ['MARKET INTELLIGENCE / FORECAST', 'Exchange Rate Prediction'],
        advisor: ['MARKET INTELLIGENCE / ADVISOR', 'Currency Exchange Advisor']
    };
    const selected = views[view] ? view : 'overview';
    for (const id of ['searchPanel', 'metricsPanel', 'analysisPanel', 'forecastPanel', 'advisorPanel', 'watchPanel'])
        el(id).hidden = !views[selected].includes(id);

    for (const button of document.querySelectorAll('[data-view]')) {
        const active = button.dataset.view === selected;
        button.classList.toggle('active', active);
        button.setAttribute('aria-current', active ? 'page' : 'false');
    }
    document.querySelector('header .eyebrow').textContent = headings[selected][0];
    document.querySelector('header h1').textContent = headings[selected][1];
    el('status').hidden = selected === 'watchlist';
    if (latest && (selected === 'analysis' || selected === 'overview')) {
        requestAnimationFrame(() => drawChart(activeRange()));
    }
    if (forecastChart && (selected === 'forecast' || selected === 'overview')) {
        requestAnimationFrame(() => forecastChart.resize());
    }}

function activeRange() {
    return Number(document.querySelector('.range.active')?.dataset.count || 30);}
function movingAverage(points, index) {
    if (index < 19) {
        return null;}
    const window = points.slice(index - 19, index + 1);
    const sum = window.reduce((total, point) => total + Number(point.close), 0);
    return sum / 20;}
function drawChart(count) {
    if (!latest || typeof Chart === 'undefined') {
        return;}
    const all = latest.points;
    const points = all.slice(-count);
    const average = all.map((point, index) => movingAverage(all, index)).slice(-count);
    if (chart) {
        chart.destroy();}
    chart = new Chart(el('chart'), {
        type: 'line',
        data: {
            labels: points.map((point) => point.date),
            datasets: [
                {
                    label: 'Closing rate',
                    data: points.map((point) => Number(point.close)),
                    borderColor: '#4ea9f9',
                    backgroundColor: 'rgba(78,169,249,.12)',
                    fill: true,
                    tension: 0.22,
                    pointRadius: 0,
                    borderWidth: 2.5
                },
                {
                    label: '20-session SMA',
                    data: average,
                    borderColor: '#ab882f',
                    pointRadius: 0,
                    borderWidth: 1.5
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { intersect: false, mode: 'index' },
            plugins: {
                legend: {display: false},
                tooltip: {
                    callbacks: {
                        label: (context) => context.dataset.label + ': ' + formatRate(context.parsed.y)
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: '#8194af', maxTicksLimit: 7 },
                    grid: { display: false }
                },
                y: {
                    ticks: { color: '#8194af', callback: (value) => formatRate(value) },
                    grid: { color: '#23334a' }
                }
            }
        }
    });
}
async function loadRates() {
    const pair = el('symbol').value.trim().toUpperCase();
    if (!/^[A-Z]{3}[-_ ]?[A-Z]{3}$/.test(pair)) {
        el('status').textContent = 'Enter a valid currency pair, for example EUR-USD.';
        return;
    }

    el('search').disabled = true;
    el('status').textContent = 'Loading ' + pair + ' historical exchange rates...';

    try {
        const response = await fetch('/api/currency/' + encodeURIComponent(pair));
        const data = await response.json();

        if (!response.ok) {
            throw new Error(errorMessage(data, 'Unable to load exchange rates'));
        }

        if (!Array.isArray(data.points) || data.points.length === 0) {
            throw new Error('The currency API returned no historical exchange rates.');
        }

        latest = data;
        latestPredictions = [];
        el('forecastResults').hidden = true;
        el('forecastStatus').textContent = 'Ready to forecast ' + data.symbol + '.';
        el('status').textContent = (data.source || 'Historical data') + ' · As of ' + data.asOf;
        el('price').textContent = formatRate(data.price);
        el('high').textContent = formatRate(data.high);
        el('low').textContent = formatRate(data.low);
        el('sma').textContent = formatRate(data.sma20);

        const change = Number(data.change);
        const percent = Number(data.changePercent);
        const changeLabel = Number.isFinite(change) && Number.isFinite(percent)
            ? (change >= 0 ? '+' : '') + formatRate(change) + ' ' + data.currency + ' (' + (percent >= 0 ? '+' : '') + percent.toFixed(2) + '%) vs previous close'
            : 'Daily change unavailable';

        el('change').textContent = changeLabel;
        el('change').className = !Number.isFinite(change) ? '' : change >= 0 ? 'positive' : 'negative';
        el('chartSymbol').textContent = data.symbol;
        el('asof').textContent = 'Daily closing rates • as of ' + data.asOf;
        el('trend').textContent = data.trend || 'Trend unavailable.';
        el('analysis').textContent = data.analysis || 'Historical analysis unavailable.';
        updateConverter();
        drawChart(activeRange());
    } catch (error) {
        el('status').textContent = 'Unable to load ' + pair + ': ' + error.message;
    } finally {
        el('search').disabled = false;
    }
}

const currencyPairs = [
    ['EUR-USD', 'Euro / US Dollar', 'Majors'],
    ['GBP-USD', 'British Pound / US Dollar', 'Majors'],
    ['USD-JPY', 'US Dollar / Japanese Yen', 'Majors'],
    ['USD-CHF', 'US Dollar / Swiss Franc', 'Majors'],
    ['USD-CAD', 'US Dollar / Canadian Dollar', 'Majors'],
    ['AUD-USD', 'Australian Dollar / US Dollar', 'Majors'],
    ['NZD-USD', 'New Zealand Dollar / US Dollar', 'Majors'],
    ['EUR-GBP', 'Euro / British Pound', 'Crosses'],
    ['EUR-JPY', 'Euro / Japanese Yen', 'Crosses'],
    ['GBP-JPY', 'British Pound / Japanese Yen', 'Crosses'],
    ['AUD-JPY', 'Australian Dollar / Japanese Yen', 'Crosses'],
    ['USD-MXN', 'US Dollar / Mexican Peso', 'Emerging markets'],
    ['USD-BRL', 'US Dollar / Brazilian Real', 'Emerging markets'],
    ['USD-INR', 'US Dollar / Indian Rupee', 'Emerging markets'],
    ['USD-CNY', 'US Dollar / Chinese Yuan', 'Emerging markets']

];

function initializeDirectory() {
    const groupSelect = el('sector');
    const groups = [...new Set(currencyPairs.map((item) => item[2]))].sort();
    for (const group of groups) {
        const option = document.createElement('option');
        option.value = group;
        option.textContent = group;
        groupSelect.append(option);
    }
    groupSelect.addEventListener('change', renderPairs);
    el('companySearch').addEventListener('input', renderPairs);
    renderPairs();
}

function renderPairs() {
    const term = el('companySearch').value.trim().toLowerCase();
    const group = el('sector').value;
    const container = el('companyList');
    container.replaceChildren();

    const matches = currencyPairs.filter((item) => {
        const groupMatches = group === 'all' || item[2] === group;
        const textMatches = item[0].toLowerCase().includes(term) || item[1].toLowerCase().includes(term);
        return groupMatches && textMatches;
    });
    for (const[pair, name, category] of matches) {
        const button = document.createElement('button');
        const title = document.createElement('strong');
        const detail = document.createElement('small');

        button.type = 'button';
        button.className = 'company-item';
        title.textContent = pair + ' - ' + name;
        detail.textContent = category;
        button.append(title, detail);
        button.addEventListener('click', () => {
            el('symbol').value = pair;
            setView('analysis');
            loadRates();
        });
        container.append(button);

    }
    if (matches.length === 0) {
        container.textContent = 'No currency pairs match your search.';
    }
}

function addChat(message, role) {
    const item = document.createElement('div');
    item.className = 'chatmsg ' + role;
    item.textContent = message;
    el('chatMessages').append(item);
    el('chatMessages').scrollTop = el('chatMessages').scrollHeight;
}

function advisorReply(question) {
    const text = question.toLowerCase();
    const caution = 'Educational information only';
    if (/hello|^hi\b|help/.test(text)) {
        return 'Ask about buying, selling, holding, risk, or moving averages. Load a currency pair for specific observations. ' + caution;
    }
    if (!latest) {
        return 'Load a currency pair first to receive historical-data analysis. ' + caution;
    }
    const rate = Number(latest.price);
    const average = Number(latest.sma20);
    const percent = Number(latest.changePercent);
    const relation = rate > average ? 'above' : rate < average ? 'below' : 'equal to';
    const snapshot = latest.symbol + ' closed at ' + formatRate(rate) + ' on ' + latest.asOf + ', '
        + relation + ' its moving average (' + formatRate(average) + '). Previous-session change: '
        + (Number.isFinite(percent) ? percent.toFixed(2) + '%' : 'unavailable') + '.';
    if (/buy|purchase|entry|invest/.test(text)) {
        return snapshot + '\nBUY CHECKLIST: Buying this pair means getting ' + latest.symbol.slice(0, 3) + ' and paying in ' + latest.currency + '. Check interest rates, inflation, upcoming central bank decisions, and your provider\'s fees and markup. A rising trend alone is not a reason to buy.\n' + caution;
    }
    if (/sell|exit|profit|stop.loss/.test(text)) {
        return snapshot + '\nSELL CHECKLIST: Selling this pair means giving up ' + latest.symbol.slice(0, 3) + ' to receive ' + latest.currency + '. Consider when you need the money, fees and markup, taxes, and upcoming central bank decisions. A falling trend alone is not a reason to sell.\n' + caution;
    }
    if (/hold|wait/.test(text)) {
        return snapshot + '\nHOLD CHECKLIST: Consider your deadline for the money, how much a worse rate would cost you, and whether exchanging in smaller parts would reduce timing risk.\n' + caution;
    }
    if (/risk|safe|loss|volatil|diversif/.test(text)) {
        return snapshot + '\nRISKS: Rates can move suddenly on interest rate decisions, inflation reports, and political news. Consider volatility, leverage, provider fees, and the limits of delayed data.\n' + caution;
    }
    if (/trend|average|sma|technical|predict|forecast|\bup\b|\bdown\b/.test(text)) {
        return snapshot + '\nTREND: ' + latest.trend + '. The moving average is a historical indicator, not a reliable forecast of future rates.\n' + caution;
    }
    return snapshot + '\nAsk about buying, selling, holding, risk, or the historical trend. ' + caution;
}

// Accept either the original ForecastService JSON or the simpler ForecastController JSON.
function normalizePredictions(result, lastDate) {
    const entries = Array.isArray(result.predictions)
        ? result.predictions
        : Array.isArray(result.forecast)
            ? result.forecast
            : [];
    const start = new Date(lastDate + 'T12:00:00');
    let cursor = new Date(start);

    function nextWeekday() {
        do {
            cursor.setDate(cursor.getDate() + 1);
        } while (cursor.getDay() === 0 || cursor.getDay() === 6);
        const year = cursor.getFullYear();
        const month = String(cursor.getMonth() + 1).padStart(2, '0');
        const day = String(cursor.getDate()).padStart(2, '0');
        return year + '-' + month + '-' + day;
    }

    return entries.map((entry) => {
        const date = nextWeekday();
        const rawRate = entry.predictedClose ?? entry.predictedPrice;
        const rate = rawRate === null || rawRate === undefined || rawRate === ''
            ? NaN
            : Number(rawRate);
        return {
            date: entry.date || date,
            predictedClose: Number.isFinite(rate) ? rate : null
        };
    });
}

function buildForecastTable(predictions) {
    const table = document.createElement('table');
    table.className = 'prediction-table';
    const heading = document.createElement('tr');
    for (const title of ['Future session', 'Predicted closing rate']) {
        const cell = document.createElement('th');
        cell.textContent = title;
        heading.append(cell);
    }
    table.append(heading);
    for (const prediction of predictions) {
        const row = document.createElement('tr');
        const dateCell = document.createElement('td');
        const rateCell = document.createElement('td');
        dateCell.textContent = prediction.date;
        rateCell.textContent = formatRate(prediction.predictedClose);
        row.append(dateCell, rateCell);
        table.append(row);
    }
    el('forecastTable').replaceChildren(table);
}

function drawForecast(predictions) {
    if (typeof Chart === 'undefined') {
        throw new Error('Chart.js did not load. Check your internet connection.');
    }
    const history = latest.points.slice(-30);
    const labels = history.map((point) =>
        point.date).concat(predictions.map((point) => point.date));
    const actual = history.map((point) =>
        Number(point.close)).concat(Array(predictions.length).fill(null));
    const predicted = Array(history.length - 1).fill(null)
        .concat([Number(history[history.length - 1].close)])
        .concat(predictions.map((point) => point.predictedClose));
    if (forecastChart) {
        forecastChart.destroy();
    }
    forecastChart = new Chart(el('forecastChart'), {
        type: 'line',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Historical close',
                    data: actual,
                    borderColor: '#4ea9f9',
                    pointRadius: 0,
                    borderWidth: 2
                },
                {
                    label: 'Experimental forecast',
                    data: predicted,
                    borderColor: '#ab882f',
                    borderDash: [7, 4],
                    pointRadius: 3,
                    borderWidth: 2
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {labels: {color: '#b7c7dd'}},
                tooltip: {
                    callbacks: {
                        label: (context) => context.dataset.label + ': ' + formatRate(context.parsed.y)
                    }
                }
            },
            scales: {
                x: {
                    ticks: {color: '#8194af', maxTicksLimit: 8},
                    grid: {display: false}
                },
                y: {
                    ticks: {color: '#8194af', callback: (value) => formatRate(value)},
                    grid: {color: '#23334a'}
                }
            }
        }
    });
}

// Plain-language summary, for example: EUR-USD is projected to move from 1.0750 to 1.0790 (+0.37%).
function forecastSummary(pair, predictions, result) {
    const current = Number(result.lastClose ?? latest.price);
    const final = predictions[predictions.length - 1];
    if (!(current > 0) || final.predictedClose === null) {
        return 'Forecast for ' + pair;
    }
    const percent = 100 * (final.predictedClose - current) / current;
    return pair + ' is projected to move from ' + formatRate(current) + ' to ' + formatRate(final.predictedClose)
        + ' (' + (percent >= 0 ? '+' : '') + percent.toFixed(2) + '%) by ' + final.date;
}

// Compares the model with simply assuming that the rate does not change.
function modelCheck(result) {
    const model = Number(result.validationMAE ?? NaN);
    const baseline = Number(result.naiveValidationMAE ?? NaN);
    if (!Number.isFinite(model) || !Number.isFinite(baseline)) {
        return 'Model accuracy could not be checked.';
    }
    return model < baseline
        ? 'In recent testing, this model did better than assuming no change from day to day.'
        : 'In recent testing, this model did NOT do better than assuming no change from day to day, so treat this forecast with caution.';
}

// Optional converter: works only when the page has convertAmount and convertResult.
function updateConverter() {
    const input = el('convertAmount');
    const output = el('convertResult');
    if (!input || !output) {
        return;
    }
    const amount = Number(input.value);
    if (!latest || input.value.trim() === '' || !Number.isFinite(amount) || amount < 0) {
        output.textContent = latest ? 'Enter a valid amount.' : 'Load a currency pair first.';
        return;
    }
    const total = (rate) => (amount * rate).toLocaleString('en-US', {
        style: 'currency',
        currency: latest.currency,
        currencyDisplay: 'code'
    });
    const base = amount.toLocaleString('en-US') + ' ' + latest.symbol.slice(0, 3);
    output.textContent = base + ' = ' + total(Number(latest.price)) + ' at the latest daily rate, before fees.';
    const final = latestPredictions[latestPredictions.length - 1];
    if (final && final.predictedClose !== null) {
        output.textContent += ' Estimate for ' + final.date + ': ' + total(final.predictedClose) + '.';
    }
}

async function generateForecast() {
    if (!latest) {
        el('forecastStatus').textContent = 'Load a currency pair first.';
        return;
    }
    const pair = latest.symbol;
    const days = Number(el('forecastDays').value);
    el('predictButton').disabled = true;
    el('forecastStatus').textContent = 'Calculating forecast...';
    try {
        const url = '/api/forecast/' + encodeURIComponent(pair) + '?days=' +
            days;
        const response = await fetch(url);
        const result = await response.json();
        if (!response.ok) {
            throw new Error(errorMessage(result, 'Forecast endpoint unavailable'));
        }
        if (!latest || latest.symbol !== pair) {
            throw new Error('The selected currency pair changed. Generate the forecast again.');
        }
        const predictions = normalizePredictions(result, result.asOf || latest.asOf);
        if (predictions.length === 0) {
            throw new Error('The backend returned no forecast rows.');
        }
        const valid = predictions.filter((item) => item.predictedClose !== null);
        if (valid.length === 0) {
            throw new Error('The backend returned no numeric predicted rates. Check the forecast JSON.');
        }
        el('forecastResults').hidden = false;
        el('forecastMAE').textContent = formatRate(result.validationMAE);
        el('baselineMAE').textContent = formatRate(result.naiveValidationMAE);
        el('forecastWarning').textContent = modelCheck(result) + ' ' + (result.method || result.model ||
            'Linear regression') + '. ' + (result.warning || result.disclaimer || 'Educational estimates only; not financial advice.');
        buildForecastTable(predictions);
        drawForecast(predictions);
        latestPredictions = predictions;
        updateConverter();
        el('forecastStatus').textContent = forecastSummary(pair, predictions, result) + ' · based on historical data as of ' + (result.asOf || latest.asOf) + ' · not live';
    } catch (error) {
        el('forecastStatus').textContent = 'Forecast unavailable: ' +
            error.message;
    } finally {
        el('predictButton').disabled = false;
    }
}

// Register all buttons only after the HTML document has loaded.
function initialize() {
    readWatchlist();
    renderWatchlist();
    initializeDirectory();
    for (const button of document.querySelectorAll('[data-view]')) {
        button.addEventListener('click', () => setView(button.dataset.view));
    }
    el('search').addEventListener('click', loadRates);
    el('symbol').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            loadRates();
        }
    });
    for (const button of document.querySelectorAll('[data-symbol]')) {
        button.addEventListener('click', () => {
            el('symbol').value = button.dataset.symbol;
            loadRates();
        });
    }
    for (const button of document.querySelectorAll('.range')) {
        button.addEventListener('click', () => {
            for (const item of document.querySelectorAll('.range')) {
                item.classList.remove('active');
            }
            button.classList.add('active');
            drawChart(activeRange());
        });
    }
    el('addwatch').addEventListener('click', () => {
        if (!latest) {
            el('status').textContent = 'Load a currency pair before adding it to the watchlist.';
            return;
        }
        if (!watchlist.includes(latest.symbol)) {
            watchlist.push(latest.symbol);
            saveWatchlist();
            renderWatchlist();
        }
    });
    el('advisorForm').addEventListener('submit', (event) => {
        event.preventDefault();
        const input = el('advisorQuestion');
        const question = input.value.trim();
        if (!question) {
            return;
        }
        addChat(question, 'user');
        addChat(advisorReply(question), 'bot');
        input.value = '';
    });
    for (const button of document.querySelectorAll('[data-prompt]')) {
        button.addEventListener('click', () => {
            setView('advisor');
            addChat(button.dataset.prompt, 'user');
            addChat(advisorReply(button.dataset.prompt), 'bot');
        });
    }
    el('convertAmount')?.addEventListener('input', updateConverter);
    el('predictButton').addEventListener('click', generateForecast);
    setView('overview');
    loadRates();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialize);
} else {
    initialize();
}
