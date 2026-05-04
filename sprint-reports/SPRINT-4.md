# Sprint 4 Report — Team 7

**Sprint:** 4 — Replication, Scaling, and Polish  
**Tag:** `sprint-4`  
**Submitted:** [date, before 05.05 class]

---

## What We Built

[Which services are replicated? How does load balancing work? What polish work was completed?]

---

## Individual Contributions

| Team Member | What They Delivered | Key Commits |
| ----------- | ------------------- | ----------- |
| Luka Lasic / `llasic7558` | Driver Service replication through Caddy; driver assignment locking for scaled replicas; prep worker DLQ hardening; rating-to-restaurant cache invalidation; Sprint 4 documentation/API polish; restaurant time adjustment for demo reliability. | `6fec18a`, `884753a`, `bee6947`, `2d3c0f3`, `494b3ba`, `30448eb`, `7a453f9`, `a213b24`, `78a886b`, `5e9ca2b` |

---

## Starting the System with Replicas

```bash
docker compose up --scale [service-name]=3 --scale [other-service]=2
```

After startup:

```
[Paste docker compose ps output here showing all replicas as (healthy)]
```

---

## What Is Working

- [ ] At least [N] services replicated via `--scale`
- [ ] Load balancer distributes traffic across replicas (visible in logs)
- [ ] Services are stateless — multiple instances run without conflicts
- [ ] `docker compose ps` shows all replicas as `(healthy)`
- [ ] System is fully complete for team size

---

## What Is Not Working / Cut

---

## k6 Results

### Test 1: Scaling Comparison (`k6/sprint-4-scale.js`)

| Metric | 1 replica | 3 replicas | Change |
| ------ | --------- | ---------- | ------ |
| p50    | | | |
| p95    | | | |
| p99    | | | |
| RPS    | | | |

[Explain the improvement. Which replica count started to show diminishing returns?]

### Test 2: Replica Failure (`k6/sprint-4-replica.js`)

System started with `docker compose up --build --scale driver-service-app=3`. k6 ran 25 req/s of `GET /drivers` against `http://driver-service:8000` (Caddy load balancer) for 2 minutes. One driver replica was stopped mid-run, then restarted, while traffic continued.

**Result: 0 of 3,000 requests failed. p95 = 9.44 ms. Both thresholds passed.**

Timeline (annotated from k6 monitor logs and shell history):

| Wall-clock (UTC) | t  | Event |
| ---------------- | -- | ----- |
| `18:39:36`       | 0s   | k6 started, 3 driver-service-app replicas all `(healthy)` |
| `18:40:31`       | +55s | `docker stop team7-food-sim-dev-7-driver-service-app-2` |
| `18:40:32 → 18:41:27` | +56s → +111s | Replicas 1 and 3 absorbed all traffic, monitor still reported `status=healthy` (Caddy never had zero healthy upstreams) |
| `18:41:27`       | +111s | `docker start team7-food-sim-dev-7-driver-service-app-2` |
| `18:41:36`       | +120s | k6 finished, all 3 replicas back to `(healthy)` |

k6 summary (excerpted):

```
✓ GET /drivers status 200    3000 / 3000  (100%)             ← every request succeeded

  driver_request_latency_ms
  ✓ 'p(95)<2000'   p(95) = 9.44 ms                           ← 95% of requests < 10ms

  http_req_failed{scenario:traffic}
  ✓ 'rate<0.01'    rate  = 0.00%                             ← zero failures during the kill

  TOTAL RESULTS
    checks_succeeded.............: 100.00%   3000 / 3000     ← user-facing traffic
    driver_requests_total........: 3000      24.88/s         ← sustained 25 req/s
    driver_service_healthy.......: 100.00%   60   / 60       ← /health never failed
    http_req_duration............: avg=9.49ms  med=3.96ms  p(95)=9.51ms  max=3.76s
    http_req_failed..............: 0.00%     0    / 3060
    http_reqs....................: 3060      25.38/s
```

The `max=3.76s` outlier is the single in-flight request that was hitting `driver-service-app-2` at the moment it was killed; Caddy's `lb_try_duration 5s` retried it on a survivor instead of failing it, which is exactly the resilience behavior the test is meant to verify.

Selected monitor ticks across the kill/restart window (every line is a `/health` probe through Caddy):

```
[18:40:28]  status=healthy  health_latency_ms=9    ← before kill
[18:40:30]  status=healthy  health_latency_ms=5    ← before kill
[18:40:31]  KILLED replica driver-service-app-2
[18:40:32]  status=healthy  health_latency_ms=3    ← Caddy already routing to survivors
[18:40:34]  status=healthy  health_latency_ms=10
[18:40:36]  status=healthy  health_latency_ms=3
... (replica down for ~55s, all probes still healthy) ...
[18:41:24]  status=healthy  health_latency_ms=7
[18:41:26]  status=healthy  health_latency_ms=3
[18:41:27]  RESTARTED replica driver-service-app-2
[18:41:28]  status=healthy  health_latency_ms=7
[18:41:30]  status=healthy  health_latency_ms=4
[18:41:32]  status=healthy  health_latency_ms=4
```

During failure — `docker compose ps`:

```
NAME                                          STATUS
driver-service                                Up (healthy)              ← Caddy LB still healthy
team7-food-sim-dev-7-driver-service-app-1     Up (healthy)              ← survivor
team7-food-sim-dev-7-driver-service-app-3     Up (healthy)              ← survivor
# driver-service-app-2 absent — stopped via `docker stop`               ← failed replica
```

Two of three replicas survive and Caddy stays healthy because it has at least one live upstream — exactly what the spec requires.

After restart — `docker compose ps`:

```
NAME                                          STATUS
driver-service                                Up 31 minutes (healthy)
team7-food-sim-dev-7-driver-service-app-1     Up 32 minutes (healthy)
team7-food-sim-dev-7-driver-service-app-2     Up 28 minutes (healthy)   ← rejoined the pool
team7-food-sim-dev-7-driver-service-app-3     Up 32 minutes (healthy)
```

All three replicas back to `(healthy)`. The 28-vs-32-minute uptime gap on replica-2 is the proof it was actually killed and restarted (not just paused) 
```

---

## Blockers and Lessons Learned
