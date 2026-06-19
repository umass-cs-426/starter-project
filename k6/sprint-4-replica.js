// Sprint 4 — Replica failure resilience
//
// What this exercises:
//   - traffic   : sustained reads against the replicated driver-service via Caddy
//                 (round-robin across driver-service-app replicas)
//   - monitor   : polls driver-service /health every 2s, logging timestamps so the
//                 report can correlate "replica down" with response-time changes
//
// How to run (TWO TERMINALS):
//
//   Terminal A — start the system with 3 driver-service replicas:
//     docker compose down -v
//     docker compose up --build --scale driver-service-app=3
//
//   Terminal B — run the test from inside Holmes:
//     docker compose exec holmes bash
//     k6 run /workspace/k6/sprint-4-replica.js
//
//   Terminal A (mid-test, ~30s in) — kill one replica, then restart it:
//     docker ps --filter name=driver-service-app --format '{{.ID}} {{.Names}}'
//     docker stop <one-replica-container-id>
//     # ...wait ~30s, watch k6 output...
//     docker start <that-same-container-id>
//
// What we expect:
//   - http_req_failed stays at 0 throughout (Caddy retries on the surviving replica).
//   - p95 may bump while one replica is down, then recover when it comes back.
//   - `docker compose ps` marks the stopped replica as unhealthy/exited while
//     the survivor stays (healthy).
//
// The test prints wall-clock timestamps with every monitor tick so the sprint
// report timeline ("0s started / 30s killed / 60s restarted / 90s recovered")
// can be reconstructed exactly from the k6 log.

import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

// driver-service is the Caddy load balancer in front of N driver-service-app
// replicas. We hit Caddy, it round-robins to a healthy replica. When a replica
// is stopped, Caddy's `lb_try_duration 5s` (see Caddyfile) makes it retry on
// another replica, which is what keeps http_req_failed at 0 during the kill.
const DRIVER_URL = "http://driver-service:8000";
const HEALTH_URL = `${DRIVER_URL}/health`;

// Custom metrics — these show up in the k6 summary and are what we paste into
// the sprint report. requests/failures give us the "no dropped requests"
// claim; latency Trend gives us p50/p95/p99 before/during/after the kill.
const requests = new Counter("driver_requests_total");
const failures = new Counter("driver_requests_failed");
const latency = new Trend("driver_request_latency_ms", true);
const healthOk = new Rate("driver_service_healthy");

export const options = {
  // Two scenarios run in parallel against the same 2-minute window:
  //   traffic — actual load (this is what we measure)
  //   monitor — observability sidecar (this is what builds the timeline)
  scenarios: {
    traffic: {
      // constant-arrival-rate guarantees 25 req/s regardless of latency, so a
      // slow replica can't artificially reduce throughput (which would hide
      // the failure). k6 will spin up VUs as needed up to maxVUs.
      executor: "constant-arrival-rate",
      rate: 25,
      timeUnit: "1s",
      duration: "2m",
      preAllocatedVUs: 20,
      maxVUs: 50,
      exec: "trafficLoad",
    },
    monitor: {
      // One VU polling /health every 2s — used purely for log timestamps so
      // we can correlate "replica killed at 14:32:05" with the latency spike.
      executor: "constant-vus",
      vus: 1,
      duration: "2m",
      exec: "monitorHealth",
    },
  },
  thresholds: {
    "http_req_failed{scenario:traffic}": ["rate<0.01"],
    // p95 may rise while down to one fewer replica, but should stay reasonable.
    "driver_request_latency_ms": ["p(95)<2000"],
  },
};

// Wall-clock timestamp helper — k6's built-in timestamps are relative to test
// start, but we want ISO times so they line up with `docker stop` shell history.
function ts() {
  return new Date().toISOString();
}

export function setup() {
  console.log(`[${ts()}] [setup] starting replica failure test against ${DRIVER_URL}`);
  console.log(`[${ts()}] [setup] >>> in another terminal, after ~30s run: docker stop <driver-service-app-replica>`);
  console.log(`[${ts()}] [setup] >>> then ~30-60s later: docker start <that-same-container>`);
  return { startedAt: ts() };
}

// Each iteration = one customer-facing read against the load-balanced endpoint.
// If Caddy fails to route this to a healthy replica within 5s, the request
// fails and `failures` increments — that is the bug we are testing for.
export function trafficLoad() {
  const res = http.get(`${DRIVER_URL}/drivers`, {
    tags: { name: "GET /drivers", scenario: "traffic" },
    timeout: "5s",
  });

  requests.add(1);
  latency.add(res.timings.duration);

  const ok = check(res, {
    "GET /drivers status 200": (r) => r.status === 200,
  });

  // Loud per-failure log — makes it easy to scan k6 output for the exact
  // moment things broke. If you see a cluster of these around the kill, the
  // replica went down faster than Caddy's health check noticed it.
  if (!ok) {
    failures.add(1);
    console.error(
      `[${ts()}] [traffic] FAIL status=${res.status} duration=${res.timings.duration}ms ` +
        `error=${res.error || "n/a"}`
    );
  }
}

// Sidecar that polls /health every 2s. This goes through Caddy too, so a tick
// here can also land on the killed replica — that's expected and fine; we use
// these logs to build the timeline column in the sprint report, not to gate
// pass/fail (the threshold above does that).
export function monitorHealth() {
  const res = http.get(HEALTH_URL, {
    tags: { name: "GET /health", scenario: "monitor" },
    timeout: "3s",
  });

  let body = null;
  try {
    body = res.status === 200 ? JSON.parse(res.body) : null;
  } catch (_) {
    body = null;
  }

  const isHealthy = res.status === 200 && body?.status === "healthy";
  healthOk.add(isHealthy);

  // One log line per 2s tick — copy these lines into the report timeline.
  console.log(
    `[${ts()}] [monitor] driver-service status=${body?.status ?? `http-${res.status}`} ` +
      `health_latency_ms=${Math.round(res.timings.duration)}`
  );

  sleep(2);
}

// Teardown runs once after both scenarios finish. The k6 summary above prints
// the aggregate p50/p95/p99 numbers; this just gives the grader/teammate a
// checklist of what to look for in the logs.
export function teardown(data) {
  console.log(`[${ts()}] [teardown] test started at ${data.startedAt}`);
  console.log(
    `[${ts()}] [teardown] check the per-second log lines above to reconstruct the timeline:`
  );
  console.log(`[${ts()}] [teardown]   - when did p95 latency rise?       (replica killed)`);
  console.log(`[${ts()}] [teardown]   - when did latency recover?        (replica restarted)`);
  console.log(`[${ts()}] [teardown]   - did any GET /drivers return non-200? (must be zero)`);
}
