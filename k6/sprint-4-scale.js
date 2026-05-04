// Sprint 4 — Scaling comparison (read endpoints from Sprint 1)
//
// Goal: run the SAME read workload against the system in two configurations
// and compare side-by-side how response times and throughput change under load.
//
//   Run A — single instance of every replicated service (baseline)
//   Run B — multiple replicas (e.g. 3) behind the existing Caddy load balancers
//
// Each replicated service in compose.yml (restaurant-service-app,
// order-service-app, driver-service-app) sits behind a Caddy reverse proxy
// that round-robins across however many `--scale` replicas exist. Hitting the
// load-balanced hostnames (restaurant-service, order-service, driver-service)
// means this script does not need to change between runs — only the compose
// scale factor changes.
//
// How to run (TWO TERMINALS, repeat for each scale factor):
//
//   Terminal A — start the system at the desired scale:
//     # Run A: single instance of each app service
//     docker compose down -v
//     docker compose up --build \
//       --scale restaurant-service-app=1 \
//       --scale order-service-app=1 \
//       --scale driver-service-app=1
//
//     # Run B: 3 replicas of each app service
//     docker compose down -v
//     docker compose up --build \
//       --scale restaurant-service-app=3 \
//       --scale order-service-app=3 \
//       --scale driver-service-app=3
//
//   Terminal B — once the stack is healthy, run k6 from inside Holmes:
//     docker compose exec holmes bash
//     k6 run --summary-export=/workspace/k6/sprint-4-scale-1x.json /workspace/k6/sprint-4-scale.js
//     # ...then for the multi-replica run...
//     k6 run --summary-export=/workspace/k6/sprint-4-scale-3x.json /workspace/k6/sprint-4-scale.js
//
// Compare the two summary JSON files (or the terminal output) side-by-side in
// the sprint report. The interesting deltas are p50 / p95 / p99 latency,
// http_reqs/s, and the `scale_endpoint_latency_ms` Trend per endpoint.
//
// What we expect:
//   - Under 1 replica, latency tails (p95/p99) climb sharply once the ramp
//     pushes past what a single app process can serve concurrently.
//   - Under N replicas, the load balancer fans requests across replicas, so
//     the same VU count produces lower p95/p99 and higher sustained RPS.

import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

// Same load-balanced hostnames as Sprint 1 — the Caddy front in compose.yml
// is what makes the same URLs work for both 1-replica and N-replica runs.
const RESTAURANT_URL = "http://restaurant-service:8000";
const ORDER_URL = "http://order-service:8000";
const DRIVER_URL = "http://driver-service:8000";

// Per-endpoint trend so the report can show which endpoint benefits most
// from scaling (the heaviest one usually wins by the largest margin).
const errorRate = new Rate("errors");
const totalReads = new Counter("read_requests_total");
const latencyAll = new Trend("scale_endpoint_latency_ms", true);
const latencyRestaurants = new Trend("scale_latency_restaurants_ms", true);
const latencyMenu = new Trend("scale_latency_menu_ms", true);
const latencyOrders = new Trend("scale_latency_orders_ms", true);
const latencyDrivers = new Trend("scale_latency_drivers_ms", true);

export const options = {
  // Ramping load: low → high → sustain → cooldown. The peak (60 VUs) is set
  // deliberately above what a single replica handles cleanly so the 1-replica
  // baseline shows queueing in the tail, while the N-replica run absorbs it.
  stages: [
    { duration: "30s", target: 20 },  // warm up
    { duration: "30s", target: 40 },  // step up
    { duration: "60s", target: 60 },  // peak — this is where scaling matters
    { duration: "30s", target: 60 },  // sustain at peak
    { duration: "15s", target: 0 },   // cooldown
  ],
  // Thresholds intentionally lenient — we are comparing two runs, not gating
  // pass/fail. Both runs should complete so the report can show the delta.
  thresholds: {
    errors: ["rate<0.05"],
    http_req_failed: ["rate<0.05"],
  },
};

// Helper: time a GET, record per-endpoint + aggregate latency, count errors.
function timedGet(url, label, latencyTrend) {
  const res = http.get(url, { tags: { name: label } });
  const ok = check(res, {
    [`${label} status 200`]: (r) => r.status === 200,
  });
  if (!ok) errorRate.add(1);
  totalReads.add(1);
  latencyAll.add(res.timings.duration);
  latencyTrend.add(res.timings.duration);
  return res;
}

export default function () {
  // ── Restaurant Service (read endpoints from Sprint 1) ──
  timedGet(`${RESTAURANT_URL}/restaurants`, "GET /restaurants", latencyRestaurants);
  timedGet(`${RESTAURANT_URL}/restaurants/1/menu`, "GET /restaurants/:id/menu", latencyMenu);

  // ── Order Service (read endpoint from Sprint 1) ──
  timedGet(`${ORDER_URL}/orders`, "GET /orders", latencyOrders);

  // ── Driver Service (read endpoint from Sprint 1) ──
  timedGet(`${DRIVER_URL}/drivers`, "GET /drivers", latencyDrivers);

  // Same think-time as Sprint 1 so per-VU pacing is identical and the only
  // variable between runs is the replica count.
  sleep(0.5);
}

export function setup() {
  console.log(
    `[setup] Sprint 4 scaling test — record this output, then re-run after ` +
      `changing the --scale factor in docker compose to compare.`
  );
}
