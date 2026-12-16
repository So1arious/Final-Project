package com.example.currency;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.*;

// Predicts the exchange rate of a currency pair, e.g. EUR-USD. A close is the price of 1 unit of the base currency in the quote currency.
public final class ForecastService {
    private ForecastService() {}
    public record Observation(String date, double close) {}
    public record Prediction(String date, double predictedClose) {}
    public static Map<String, Object> forecast(List<Observation> observations, int horizon) {
        if (horizon < 1 || horizon > 10) throw new IllegalArgumentException("Horizon must be 1-10 sessions");
        List<Observation> rates = observations.stream()
                .filter(o -> !isWeekend(LocalDate.parse(o.date())))
                .toList();
        if (rates.size() < 30) {throw new IllegalArgumentException("At least 30 weekday exchange rates are required");}
        for (Observation o : rates) {if (!Double.isFinite(o.close()) || o.close() <= 0) {throw new IllegalArgumentException("Invalid exchange rate");}
        }
        int n = Math.min(30, rates.size());
        List<Observation> recent = rates.subList(rates.size() - n, rates.size());
        // Chronological 80/20 holdout; no future data used to fit validation model.
        int split = (int) Math.floor(n * 0.8);
        double[] train = recent.subList(0, split).stream().mapToDouble(Observation::close).toArray();
        double[] validation = recent.subList(split, n).stream().mapToDouble(Observation::close).toArray();
        double[] initialFit = fit(train);
        double mae = 0, naiveMae = 0;
        for (int i = 0; i < validation.length; i++) {
            mae += Math.abs(validation[i] - predict(initialFit, split + i));
            naiveMae += Math.abs(validation[i] - recent.get(split + i - 1).close());
        }
        mae /= validation.length;
        naiveMae /= validation.length;
        double[] all = recent.stream().mapToDouble(Observation::close).toArray();
        double[] model = fit(all);
        LocalDate date = LocalDate.parse(recent.get(n - 1).date());
        List<Prediction> future = new ArrayList<>();
        for (int i = 1; i <= horizon; i++) {
            do {date = date.plusDays(1);} while (isWeekend(date));
            future.add(new Prediction(date.toString(), Math.max(0, predict(model, n - 1 + i))));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("model", "Ordinary least squares linear trend (30 latest weekday exchange rates)");
        out.put("asOf", recent.get(n - 1).date());
        out.put("lastClose", recent.get(n - 1).close());
        out.put("horizon", horizon);
        out.put("predictions", future);
        out.put("validationMAE", mae);
        out.put("naiveValidationMAE", naiveMae);
        out.put("validationSessions", validation.length);
        out.put("method", "80% chronological training, 20% holdout; final model refitted on latest 30 weekday exchange rates");
        out.put("warning", "Experimental educational extrapolation, not a reliable signal to exchange or trade currency. " +
                "Dates skip weekends but not market holidays. No confidence intervals. Compare validation error against naive baseline.");
        return out;
    }

    private static boolean isWeekend(LocalDate date) {
        return date.getDayOfWeek() == DayOfWeek.SATURDAY || date.getDayOfWeek() == DayOfWeek.SUNDAY;
    }

    private static double[] fit(double[] y) {
        double mx = (y.length - 1) / 2.0, my = Arrays.stream(y).average().orElse(0), num = 0, den = 0;
        for (int i = 0; i < y.length; i++) {num += (i - mx) * (y[i] - my);den += (i - mx) * (i - mx);}
        double slope=den==0?0:num/den;
        return new double[]{my-slope*mx,slope};
    }
    private static double predict(double[] fit, int x) {return fit[0] + fit[1] * x;}
}
