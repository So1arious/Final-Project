package com.example.currency;

// fasterxml fast java processing library which serialize java objects into json.
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
// springframework provides the web layer: routing, request parameters and HTTP errors.
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

// RestController returns the responses in JSON format
@RestController
@RequestMapping("/api")
public class CurrencyController {

    // The mapper turns the JSON text from the exchange-rate provider into a tree of key-value pairs, like a dictionary.
    // Here it is used to look up the daily rates of a currency pair by date.
    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();
    private final Map<String, CacheItem> cache = new ConcurrentHashMap<>();

    @Value("${ALPHA_VANTAGE_API_KEY:}")
    private String apiKey;

    record CacheItem(long expiresAt, Map<String, Object> payload) {}
    record Point(String date, double open, double high, double low, double close) {}

    @GetMapping("/forecast/{pair}")
    public Map<String, Object> forecast(
            @PathVariable String pair,
            @RequestParam(defaultValue = "5") int days
    ) throws Exception {
        if (days < 1 || days > 10) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "days must be 1-10");
        }

        Map<String, Object> snapshot = currency(pair);
        List<Point> points = (List<Point>) snapshot.get("points");

        try {
            Map<String, Object> result = new LinkedHashMap<>(
                    ForecastService.forecast(
                            points.stream()
                                    .map(p -> new ForecastService.Observation(p.date(), p.close()))
                                    .toList(),
                            days
                    )
            );
            result.put("symbol", snapshot.get("symbol"));
            result.put("source", snapshot.get("source"));
            return result;
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, e.getMessage());
        }
    }

    @GetMapping("/currency/{pair}")
    public Map<String, Object> currency(@PathVariable String pair) throws Exception {
        // EURUSD, EUR-USD, EUR_USD and eur usd are all the same pair.
        pair = pair.toUpperCase(Locale.ROOT).replaceAll("[-_ ]", "");

        if (!pair.matches("[A-Z]{6}") || pair.substring(0, 3).equals(pair.substring(3))) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Invalid currency pair, use a format like EUR-USD"
            );
        }

        String base = pair.substring(0, 3);
        String quote = pair.substring(3);
        String symbol = base + "-" + quote;

        // Cache is the temporary storage, looked up by currency pair.
        CacheItem saved = cache.get(symbol);
        if (saved != null && saved.expiresAt() > System.currentTimeMillis()) {
            return saved.payload();
        }

        if (apiKey.isBlank()) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "set ALPHA_VANTAGE_API_KEY to load exchange rates"
            );
        }
        String url = "https://www.alphavantage.co/query?function=FX_DAILY&from_symbol="
                + base + "&to_symbol=" + quote + "&outputsize=compact&apikey=" + apiKey;

        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(20))
                .GET()
                .build();

        HttpResponse<String> response;
        try {
            response = client.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Exchange rate provider unavailable");
        }

        if (response.statusCode() != 200) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Exchange rate provider returned " + response.statusCode()
            );
        }

        JsonNode root = mapper.readTree(response.body());
        JsonNode series = root.path("Time Series FX (Daily)");

        if (!series.isObject() || series.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    root.path("Information").asText(
                            root.path("Note").asText(
                                    root.path("Error Message").asText("No data for currency pair or provider limit reached")
                            )
                    )
            );
        }

        List<Point> points = new ArrayList<>();
        Iterator<String> dates = series.fieldNames();
        while (dates.hasNext()) {
            String date = dates.next();
            JsonNode d = series.get(date);
            points.add(new Point(
                    date,
                    d.path("1. open").asDouble(),
                    d.path("2. high").asDouble(),
                    d.path("3. low").asDouble(),
                    d.path("4. close").asDouble()
            ));
        }

        points.sort(Comparator.comparing(Point::date));

        Point last = points.get(points.size() - 1);
        double previous = points.size() > 1 ? points.get(points.size() - 2).close() : last.close();
        double change = last.close() - previous;
        double pct = previous == 0 ? 0 : 100 * change / previous;

        int count = Math.min(20, points.size());
        double sma = points.subList(points.size() - count, points.size())
                .stream()
                .mapToDouble(Point::close)
                .average()
                .orElse(last.close());

        String trend = last.close() > sma * 1.005 ? "Bullish"
                : last.close() < sma * .995 ? "Bearish"
                : "Neutral";

        String explanation = "The latest " + base + "/" + quote + " close is "
                + (last.close() >= sma ? "above" : "below") + " the " + count
                + "-session simple moving average. This is a historical trend indicator, not a prediction or recommendation to exchange or trade currency.";

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("symbol", symbol);
        result.put("asOf", last.date());
        result.put("currency", quote);
        result.put("price", last.close());
        result.put("change", change);
        result.put("changePercent", pct);
        result.put("high", last.high());
        result.put("low", last.low());
        result.put("sma20", sma);
        result.put("trend", trend);
        result.put("analysis", explanation);
        result.put("points", points);
        result.put("source", "Alpha Vantage daily historical exchange rates; not live");

        cache.put(symbol, new CacheItem(System.currentTimeMillis() + 60 * 60 * 1000, result));

        return result;
    }
}
