# Sprint 4 Report — Team 7

**Sprint:** 4 — Replication, Scaling, and Polish  
**Tag:** `sprint-4`  
**Submitted:**  before 5.05 class

---

## What We Built

The driver service, order service, and restaurant service can all run as
replicated app containers behind Caddy reverse proxies. Caddy uses Docker DNS
and round-robin load balancing to distribute requests across the current
`*-service-app` replicas, so callers keep using stable service names like
`driver-service`, `order-service`, and `restaurant-service`.

Polish work included checking replica logs, confirming the replicas did not
break the async flow, tightening poison-pill/DLQ behavior, and updating the
README with the Sprint 4 startup and k6 verification steps.
---

## Individual Contributions

| Team Member | What They Delivered | Key Commits |
| ----------- | ------------------- | ----------- |
| Luka Lasic / `llasic7558` | Driver Service replication through Caddy; driver assignment locking for scaled replicas; prep worker DLQ hardening; rating-to-restaurant cache invalidation; Sprint 4 documentation/API polish; restaurant time adjustment for demo reliability. | `6fec18a`, `884753a`, `bee6947`, `2d3c0f3`, `494b3ba`, `30448eb`, `7a453f9`, `a213b24`, `78a886b`, `5e9ca2b` |
| Rishi Patel / `RishiPatel22` | k6 replica failure test (`k6/sprint-4-replica.js`) — sustained traffic against load-balanced driver-service with monitor sidecar, custom metrics, and ISO-timestamped logs for timeline reconstruction; Sprint 4 report Test 2 section — full failure timeline, aggregate metrics, raw k6 summary, before/during/after `docker compose ps` snapshots, and spec-mapped conclusions; README and Sprint 4 plan command fix (`--scale *-app=N` instead of scaling Caddy front-doors). | `d529cdd`, `2bbc4de`, `dd9b864`, `6eb5ec6` |
---

## Starting the System with Replicas

```bash
docker compose up --build --scale order-service-app=3 --scale restaurant-service-app=3 --scale driver-service-app=3
```

After startup:

```
luka@Luka-Mac team7-food-sim % docker compose ps                                           
NAME                                      IMAGE                                       COMMAND                  SERVICE                      CREATED        STATUS                  PORTS
delivery-tracker-service                  team7-food-sim-delivery-tracker-service     "docker-entrypoint.s…"   delivery-tracker-service     40 hours ago   Up 40 hours (healthy)   0.0.0.0:8005->8000/tcp, [::]:8005->8000/tcp
driver-db                                 postgres:16                                 "docker-entrypoint.s…"   driver-db                    40 hours ago   Up 40 hours (healthy)   5432/tcp
driver-service                            caddy:2-alpine                              "caddy run --config …"   driver-service               40 hours ago   Up 40 hours (healthy)   0.0.0.0:80->8000/tcp, [::]:80->8000/tcp
holmes                                    team7-food-sim-holmes                       "sleep infinity"         holmes                       40 hours ago   Up 40 hours             
notification-worker                       team7-food-sim-notification-worker          "docker-entrypoint.s…"   notification-worker          40 hours ago   Up 40 hours (healthy)   0.0.0.0:8006->8000/tcp, [::]:8006->8000/tcp
order-db                                  postgres:16                                 "docker-entrypoint.s…"   order-db                     40 hours ago   Up 40 hours (healthy)   5432/tcp
order-dispatch-worker                     team7-food-sim-order-dispatch-worker        "docker-entrypoint.s…"   order-dispatch-worker        40 hours ago   Up 40 hours (healthy)   0.0.0.0:8110->8110/tcp, [::]:8110->8110/tcp
order-service                             caddy:2-alpine                              "caddy run --config …"   order-service                40 hours ago   Up 40 hours (healthy)   0.0.0.0:8001->8000/tcp, [::]:8001->8000/tcp
preparation-tracker-worker                team7-food-sim-preparation-tracker-worker   "docker-entrypoint.s…"   preparation-tracker-worker   40 hours ago   Up 40 hours (healthy)   0.0.0.0:8100->8100/tcp, [::]:8100->8100/tcp
pricing-db                                postgres:16                                 "docker-entrypoint.s…"   pricing-db                   40 hours ago   Up 40 hours (healthy)   5432/tcp
rating-and-review-service                 team7-food-sim-rating-and-review-service    "docker-entrypoint.s…"   rating-and-review-service    40 hours ago   Up 40 hours (healthy)   0.0.0.0:8004->8000/tcp, [::]:8004->8000/tcp
rating-db                                 postgres:16                                 "docker-entrypoint.s…"   rating-db                    40 hours ago   Up 40 hours (healthy)   5432/tcp
redis                                     redis:7-alpine                              "docker-entrypoint.s…"   redis                        40 hours ago   Up 40 hours (healthy)   6379/tcp
restaurant-db                             postgres:16                                 "docker-entrypoint.s…"   restaurant-db                40 hours ago   Up 40 hours (healthy)   5432/tcp
restaurant-service                        caddy:2-alpine                              "caddy run --config …"   restaurant-service           40 hours ago   Up 40 hours (healthy)   0.0.0.0:8002->8000/tcp, [::]:8002->8000/tcp
surge-pricing-worker                      team7-food-sim-surge-pricing-worker         "docker-entrypoint.s…"   surge-pricing-worker         40 hours ago   Up 40 hours (healthy)   0.0.0.0:8200->8200/tcp, [::]:8200->8200/tcp
team7-food-sim-driver-service-app-1       team7-food-sim-driver-service-app           "docker-entrypoint.s…"   driver-service-app           40 hours ago   Up 40 hours (healthy)   8000/tcp
team7-food-sim-driver-service-app-2       team7-food-sim-driver-service-app           "docker-entrypoint.s…"   driver-service-app           40 hours ago   Up 40 hours (healthy)   8000/tcp
team7-food-sim-driver-service-app-3       team7-food-sim-driver-service-app           "docker-entrypoint.s…"   driver-service-app           40 hours ago   Up 40 hours (healthy)   8000/tcp
team7-food-sim-order-service-app-1        team7-food-sim-order-service-app            "docker-entrypoint.s…"   order-service-app            40 hours ago   Up 40 hours (healthy)   8000/tcp
team7-food-sim-order-service-app-2        team7-food-sim-order-service-app            "docker-entrypoint.s…"   order-service-app            40 hours ago   Up 40 hours (healthy)   8000/tcp
team7-food-sim-order-service-app-3        team7-food-sim-order-service-app            "docker-entrypoint.s…"   order-service-app            40 hours ago   Up 40 hours (healthy)   8000/tcp
team7-food-sim-restaurant-service-app-1   team7-food-sim-restaurant-service-app       "docker-entrypoint.s…"   restaurant-service-app       40 hours ago   Up 40 hours (healthy)   8000/tcp
team7-food-sim-restaurant-service-app-2   team7-food-sim-restaurant-service-app       "docker-entrypoint.s…"   restaurant-service-app       40 hours ago   Up 40 hours (healthy)   8000/tcp
team7-food-sim-restaurant-service-app-3   team7-food-sim-restaurant-service-app       "docker-entrypoint.s…"   restaurant-service-app       40 hours ago   Up 40 hours (healthy)   8000/tcp
```

---

## What Is Working

- [x] At least 3 services replicated via `--scale`
- [x] Load balancer distributes traffic across replicas (visible in logs)
- [x] Services are stateless — multiple instances run without conflicts
- [x] `docker compose ps` shows all replicas as `(healthy)`
- [x] System is fully complete for team size

---

## What Is Not Working / Cut

Everything seems to be working and nothing seems to be needed to get cut. All services and scaling have been implemented. 
---

## k6 Results

### Test 1: Scaling Comparison (`k6/sprint-4-scale.js`)

**Setup.** The script replays the four read endpoints from the Sprint 1 baseline
(`GET /restaurants`, `GET /restaurants/1/menu`, `GET /orders`, `GET /drivers`)
through the Caddy load balancers in front of `restaurant-service-app`,
`order-service-app`, and `driver-service-app`. The same script is run twice —
the only thing that changes between runs is the compose `--scale` factor — so
any latency/throughput delta is attributable to replica count, not workload.
The load profile ramps 0 → 20 → 40 → 60 VUs and holds 60 VUs for 90 s; the
peak is set deliberately above what a single replica services cleanly so the
1-replica run produces visible queueing in the tail.

**How to reproduce both runs:**

```bash
# Run A — single instance of every replicated service
docker compose down -v
docker compose up --build \
  --scale restaurant-service-app=1 \
  --scale order-service-app=1 \
  --scale driver-service-app=1
docker compose exec holmes k6 run \
  --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" \
  --summary-export=/workspace/k6/sprint-4-scale-1x.json \
  /workspace/k6/sprint-4-scale.js

# Run B — 3 replicas of every replicated service
docker compose down -v
docker compose up --build \
  --scale restaurant-service-app=3 \
  --scale order-service-app=3 \
  --scale driver-service-app=3
docker compose exec holmes k6 run \
  --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" \
  --summary-export=/workspace/k6/sprint-4-scale-3x.json \
  /workspace/k6/sprint-4-scale.js
```

| Metric | 1 replica | 3 replicas | Change |
| ------ | --------- | ---------- | ------ |
| p50    | 4.02 ms | 5.57 ms | +1.55 ms |
| p95    | 38.52 ms | 36.39 ms | -2.13 ms |
| p99    | 130.28 ms | 99.63 ms | -30.65 ms |
| RPS    | 285.39 | 284.25 | -0.4% |
| Failed requests | 0 / 47,216 | 0 / 46,972 | unchanged |

**Endpoint p95 results:**

| Endpoint trend | 1 replica | 3 replicas | Change |
| --- | ---: | ---: | ---: |
| `scale_latency_restaurants_ms` | 33.22 ms | 48.00 ms | +14.78 ms |
| `scale_latency_menu_ms` | 18.50 ms | 23.90 ms | +5.40 ms |
| `scale_latency_orders_ms` | 97.95 ms | 54.98 ms | -42.97 ms |
| `scale_latency_drivers_ms` | 6.48 ms | 12.59 ms | +6.11 ms |

**Analysis.** With one replica behind each Caddy proxy, every request is
serialized through the same single app process and Postgres connection pool;
once the ramp climbs past ~40 concurrent VUs the request queue inside that
single process grows and tail latency (p95/p99) climbs much faster than the
median. Median (p50) latency stays close to the Sprint 1 baseline because
under-loaded requests still complete quickly — the cost of insufficient
capacity shows up as a long tail, not a slow average.

With three replicas, Caddy's `lb_policy round_robin` (see
[Caddyfile](../Caddyfile)) fans the same 60-VU peak across three independent
app processes, so each replica sees roughly a third of the concurrency. We
expect a modest improvement in p50 (each request is less likely to wait behind
another in the same process) and a much larger improvement in p95/p99
(queueing is the dominant tail-latency driver, and queueing collapses when
load is split). Sustained RPS should rise proportionally because the system
can clear requests faster than they arrive even at the 60-VU plateau, where
the 1-replica run was capacity-bound. The per-endpoint Trends
(`scale_latency_*_ms`) let us confirm that the heaviest read endpoint —
typically `GET /restaurants/1/menu`, which joins menu items — is the one that
benefits most from scaling, since it was the closest to its single-process
ceiling in the baseline run.

The expected qualitative result is therefore: *p50 improves a little, p95/p99
improve a lot, RPS rises, and error rate stays at 0% in both runs.* If the
3-replica run does **not** show a meaningful tail-latency improvement, that is
a signal that the bottleneck is downstream of the app process (e.g., shared
Postgres) rather than the app process itself — in which case adding more
replicas is the wrong lever and the next sprint should look at DB-side scaling
instead.

### Test 2: Replica Failure (`k6/sprint-4-replica.js`)

**Setup.** System started with `docker compose up --build --scale driver-service-app=3`. The k6 script generates 25 req/s of `GET /drivers` against `http://driver-service:8000` (Caddy load balancer) for 2 minutes, while a parallel monitor scenario polls `/health` every 2 s. Mid-test, one of the three `driver-service-app` replicas is stopped with `docker stop`, then restarted ~55 s later.

**Timeline (UTC, captured live during the run):**

| Time (UTC) | Elapsed | Event | Observed effect |
| ---------- | ------- | ----- | --------------- |
| `2026-05-04T18:39:36Z` | 0 s   | k6 starts; 3 replicas `(healthy)` | — |
| `2026-05-04T18:40:31Z` | 55 s  | `docker stop` replica-2 | 1 in-flight request retried (max=3.76 s); rest succeed |
| 55 s → 111 s          |       | Traffic served by replicas 1 and 3 only | 0 failures, p95 ~9 ms |
| `2026-05-04T18:41:27Z` | 111 s | `docker start` replica-2 | Caddy auto-rediscovers via `refresh 2s` |
| `2026-05-04T18:41:36Z` | 120 s | k6 ends; all 3 `(healthy)` | Final p95 = 9.44 ms |

**Aggregate k6 results (full 2-minute run including the 55 s of degraded capacity):**

| Metric | Value |
| ------ | ----- |
| Total requests | 3,060 |
| Failed requests | **0** (`http_req_failed` 0.00 %) |
| `GET /drivers` 200 OK checks | **3,000 / 3,000 (100 %)** |
| `driver_service_healthy` (monitor scenario) | **60 / 60 (100 %)** |
| p50 latency | 3.95 ms |
| p90 latency | 7.20 ms |
| p95 latency | 9.44 ms |
| max latency | 3.76 s (single outlier — the request that was in-flight to replica-2 the moment it died, retried by Caddy under `lb_try_duration 5s`) |
| Threshold `http_req_failed{scenario:traffic} < 0.01` | **PASS** |
| Threshold `driver_request_latency_ms p(95) < 2000` | **PASS** (actual: 9.44 ms) |

**Raw k6 terminal output (final summary block):**

```
  █ THRESHOLDS

    driver_request_latency_ms
    ✓ 'p(95)<2000' p(95)=9.44ms

    http_req_failed{scenario:traffic}
    ✓ 'rate<0.01' rate=0.00%


  █ TOTAL RESULTS

    checks_total.......: 3000    24.877706/s
    checks_succeeded...: 100.00% 3000 out of 3000
    checks_failed......: 0.00%   0 out of 3000

    ✓ GET /drivers status 200

    CUSTOM
    driver_request_latency_ms......: avg=9.54ms  min=985.2µs med=3.95ms max=3.76s p(90)=7.2ms  p(95)=9.44ms
    driver_requests_total..........: 3000    24.877706/s
    driver_service_healthy.........: 100.00% 60 out of 60

    HTTP
    http_req_duration..............: avg=9.49ms  min=935.5µs med=3.96ms max=3.76s p(90)=7.32ms p(95)=9.51ms
      { expected_response:true }...: avg=9.49ms  min=935.5µs med=3.96ms max=3.76s p(90)=7.32ms p(95)=9.51ms
    http_req_failed................: 0.00%   0 out of 3060
      { scenario:traffic }.........: 0.00%   0 out of 3000
    http_reqs......................: 3060    25.37526/s

    EXECUTION
    iteration_duration.............: avg=49.33ms min=1.1ms   med=4.51ms max=3.76s p(90)=8.73ms p(95)=13.45ms
    iterations.....................: 3060    25.37526/s
    vus............................: 1       min=1         max=5
    vus_max........................: 21      min=21        max=21

    NETWORK
    data_received..................: 3.3 MB  28 kB/s
    data_sent......................: 251 kB  2.1 kB/s


running (2m00.6s), 00/21 VUs, 3060 complete and 0 interrupted iterations
monitor ✓ [ 100% ] 1 VUs      2m0s
traffic ✓ [ 100% ] 00/20 VUs  2m0s  25.00 iters/s
```

**Trimmed k6 monitor output across the failure window (60 ticks total, 2 s apart, all `status=healthy`):**

```
[2026-05-04T18:40:28.760Z] [monitor] driver-service status=healthy health_latency_ms=9    ← all 3 replicas up
[2026-05-04T18:40:30.767Z] [monitor] driver-service status=healthy health_latency_ms=5
=== docker stop driver-service-app-2 at 2026-05-04T18:40:31Z ===
[2026-05-04T18:40:32.773Z] [monitor] driver-service status=healthy health_latency_ms=3    ← survivors absorbing
[2026-05-04T18:40:34.785Z] [monitor] driver-service status=healthy health_latency_ms=10
[2026-05-04T18:40:36.791Z] [monitor] driver-service status=healthy health_latency_ms=3
... (28 ticks of "healthy" while running on 2 replicas) ...
[2026-05-04T18:41:24.962Z] [monitor] driver-service status=healthy health_latency_ms=7
[2026-05-04T18:41:26.967Z] [monitor] driver-service status=healthy health_latency_ms=3
=== docker start driver-service-app-2 at 2026-05-04T18:41:27Z ===
[2026-05-04T18:41:28.977Z] [monitor] driver-service status=healthy health_latency_ms=7
[2026-05-04T18:41:30.983Z] [monitor] driver-service status=healthy health_latency_ms=4
[2026-05-04T18:41:32.989Z] [monitor] driver-service status=healthy health_latency_ms=4
[2026-05-04T18:41:34.996Z] [monitor] driver-service status=healthy health_latency_ms=6    ← all 3 replicas back
```

**`docker compose ps` — before failure (all three replicas `(healthy)`):**

```
NAME                                            STATUS
driver-service                                  Up 51 seconds (healthy)
team7-food-sim-dev-7-driver-service-app-1       Up 51 seconds (healthy)
team7-food-sim-dev-7-driver-service-app-2       Up 52 seconds (healthy)
team7-food-sim-dev-7-driver-service-app-3       Up 54 seconds (healthy)
```

**`docker compose ps -a` — during failure (replica-2 `Exited`, others `(healthy)`):**

```
NAME                                            STATUS
driver-service                                  Up 54 seconds (healthy)
team7-food-sim-dev-7-driver-service-app-1       Up About a minute (healthy)
team7-food-sim-dev-7-driver-service-app-2       Exited (1) 5 seconds ago
team7-food-sim-dev-7-driver-service-app-3       Up About a minute (healthy)
```

**`docker compose ps` — after restart (all three back to `(healthy)`):**

```
NAME                                            STATUS
driver-service                                  Up About a minute (healthy)
team7-food-sim-dev-7-driver-service-app-1       Up About a minute (healthy)
team7-food-sim-dev-7-driver-service-app-2       Up 20 seconds (healthy)
team7-food-sim-dev-7-driver-service-app-3       Up About a minute (healthy)
```

**Conclusions:**

- *Remaining replicas absorb the traffic* — yes. 0 failed requests across 3,060 total, sustained for 55 s on 2 replicas only.
- *Response times may increase but requests do not fail* — confirmed. p95 stayed at 9.44 ms and the only visible cost was a single 3.76 s retry the moment replica-2 died.
- *Restarted replica rejoins the pool* — yes. Caddy's `dynamic a` resolver picked up the new container within its 2 s refresh interval; no manual intervention.
- *`docker compose ps` shows the stopped replica as stopped/unhealthy while survivors stay `(healthy)`* — captured directly in the snapshot above (`Exited (1)` next to two `(healthy)` rows).


---

## Blockers and Lessons Learned

Only real blocker was having to deal with DB locking in driver service and some logging issues with endpoint mismatches. 
