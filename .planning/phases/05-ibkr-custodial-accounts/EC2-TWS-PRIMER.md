# EC2 TWS Gateway — Decision Primer

> **Purpose:** This document explains the open EC2 architecture decisions for Phase 5 so that a non-infrastructure-specialist can make informed choices before planning begins.
>
> **Status:** EC2 context is INCOMPLETE. Phase 5 planning is blocked on these decisions. Review this document, then run `/gsd:discuss-phase 5` to add the missing decisions to CONTEXT.md.

---

## What Is the TWS Gateway and Why Does It Need EC2?

**IBKR TWS (Trader WorkStation)** is the software that communicates with IBKR's trading systems in real time — market data, order placement, account monitoring. Unlike most modern APIs (REST/HTTP), TWS uses a **persistent TCP socket connection**.

A persistent socket means:

- The connection must stay alive 24/7
- It cannot tolerate being killed and restarted between requests (as a Lambda would be)
- It must run on a long-lived server, not a serverless function

That's why the architecture requires EC2 — it's the only compute option in AWS that gives you a persistent, always-on process.

**IB Gateway** is a lightweight version of TWS (no GUI) designed for automated systems. It exposes the same socket API that TWS does but without the trading workstation overhead.

**IBC (IB Controller)** is a separate utility that auto-starts IB Gateway, handles authentication headlessly (no manual login required), and restarts the gateway if it crashes. Without IBC, someone would need to manually log into the TWS GUI to start the connection.

---

## The Open Decisions

### Decision 1: Hot Standby vs. Single Primary for Phase 5

**What is High Availability (HA)?**

HA means the system keeps working even if one machine fails. For the TWS Gateway, HA means:

- If the primary EC2 instance has a hardware failure or goes down for maintenance, trading continues on a standby instance
- No manual intervention required

**Option A — Single Primary (Phase 5), Standby Later (Phase 6)**

Phase 5 provisions one EC2 instance. The CDK code documents a second instance as a "ready to activate" commented-out resource. Phase 6 activates the standby when the gateway carries live trading.

| Pros                                                     | Cons                                               |
| -------------------------------------------------------- | -------------------------------------------------- |
| Simpler for Phase 5 (IBKR not yet carrying live trading) | Single point of failure during Phase 5 development |
| Faster to build and deploy                               | Must revisit infrastructure when Phase 6 starts    |
| Lower cost (~$50/month vs ~$100/month for two instances) | Brief downtime if EC2 has a hardware failure       |

**When this is acceptable:** Phase 5 only validates that the connection works — it doesn't yet use the gateway for real trading or risk management. A brief downtime during development is recoverable.

**Option B — Hot Standby from Day One**

Both EC2 instances are running in different Availability Zones (different data centers in the same region). If the primary fails, the standby takes over automatically.

| Pros                                    | Cons                                                                                                           |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| No single point of failure from day one | More complex: requires session management (both instances can't connect to IBKR simultaneously on one account) |
| Production-ready immediately            | ~2× EC2 cost                                                                                                   |
| No Phase 6 infrastructure migration     | More setup in Phase 5                                                                                          |

**Important constraint for hot standby:** IBKR allows only **one active TWS session per account** at a time. A true hot standby with automatic failover requires either:

- A primary/standby health check that promotes the standby only when primary is confirmed dead
- Or a separate IBKR account for the standby (more complex licensing)

**Recommendation:** Single primary for Phase 5. The standby matters when Phase 6 puts live trading on the connection. Document the standby design in Phase 5 so Phase 6 can activate it without redesign.

---

### Decision 2: EC2 Auto-Recovery vs. Auto-Scaling Group

These are two different AWS mechanisms for handling EC2 failure.

**EC2 Auto-Recovery** (what D-09 specifies):

- AWS monitors the EC2 instance for hardware failures
- If the underlying hardware fails, AWS automatically moves the instance to a new host
- The instance keeps the same IP address, EBS volume, and instance ID
- Recovery takes 1–10 minutes
- **Does NOT restart on application failure** (e.g., IB Gateway crashes but EC2 is fine)

**Auto-Scaling Group (ASG):**

- Maintains a minimum number of running instances
- Replaces instances that fail health checks (both hardware AND application-level)
- Can also scale up/down based on load (not relevant for a single TWS gateway)
- More complex to set up, but more robust failure recovery

**What D-09 currently specifies:** EC2 Auto-Recovery only.

**The gap:** Auto-Recovery handles hardware failures, but if IB Gateway crashes (which happens occasionally — the TWS software is known to be temperamental), the EC2 keeps running but the gateway is dead. Without an ASG or a watchdog process, no automatic restart occurs.

**Common solution:** Use **IBC** (already in the architecture) as the watchdog. IBC monitors IB Gateway and restarts it if it crashes. This covers application-level failures. Auto-Recovery covers hardware failures. Together, they provide reasonable resilience without needing a full ASG.

**Open decision:** Is EC2 Auto-Recovery + IBC sufficient, or do you want an ASG for full self-healing?

---

### Decision 3: Network Architecture — NAT Gateway vs. Elastic IP

This affects how the EC2 communicates with IBKR's servers.

**Option A — NAT Gateway (Phase 2's existing NAT)**

The EC2 is in a private subnet with no public IP. Outbound traffic routes through the shared NAT Gateway that Phase 2 provisions. The NAT Gateway has a static Elastic IP that IBKR sees as the source.

```
EC2 (private subnet, no public IP)
    → Private network
        → NAT Gateway (shared, public subnet, Elastic IP)
            → IBKR servers
```

| Pros                                        | Cons                                                                                                                       |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| EC2 is not directly exposed to the internet | NAT Gateway is shared with all services — if IBKR whitelists IPs, they whitelist the NAT IP, which other services also use |
| No additional Elastic IP cost for EC2       | Slight network hop vs. direct connection                                                                                   |
| Consistent with Phase 2's VPC design        |                                                                                                                            |

**Option B — Dedicated Elastic IP on EC2**

The EC2 gets its own Elastic IP (a fixed public IP address). IBKR can whitelist this specific IP.

```
EC2 (private subnet, dedicated Elastic IP)
    → IBKR servers
```

| Pros                                                   | Cons                                                              |
| ------------------------------------------------------ | ----------------------------------------------------------------- |
| IBKR whitelists The Standard's specific TWS IP         | EC2 is more directly reachable (if security groups aren't strict) |
| Clear identity: "this IP is our TWS gateway"           | Elastic IP costs ~$3.60/month when attached, $0.005/hr when not   |
| IBKR documentation recommends a fixed IP for stability | Requires managing the Elastic IP lifecycle                        |

**Context:** IBKR's TWS documentation recommends a stable outbound IP for production connections. Some IBKR environments (particularly the live trading servers) perform IP-based validation. Using the shared NAT Gateway IP is generally fine for dev/staging, but for production live trading, a dedicated Elastic IP is the safer choice.

**Recommendation:** Start with NAT Gateway (simpler, consistent with Phase 2). When Phase 6 activates live trading, evaluate whether IBKR requires IP whitelisting and add a dedicated Elastic IP at that point.

---

### Decision 4: IaC Tool for EC2 (already partially decided)

You've already chosen **AWS CDK (TypeScript)** for the EC2 provisioning. This is documented in CONTEXT.md.

No additional decision needed here — CDK was selected during the discussion.

---

## Summary of Open Decisions

| Decision                                         | Options                                        | Recommendation                                              | Blocker?                             |
| ------------------------------------------------ | ---------------------------------------------- | ----------------------------------------------------------- | ------------------------------------ |
| HA: Hot standby vs. single primary               | Single primary (Phase 5) \| Hot standby (now)  | Single primary for Phase 5; standby in Phase 6              | No — can proceed with single primary |
| Application recovery: Auto-Recovery only vs. ASG | Auto-Recovery + IBC                            | Auto-Recovery + IBC is sufficient for Phase 5               | No                                   |
| Network: NAT Gateway vs. Elastic IP              | NAT Gateway (Phase 5) \| Elastic IP (Phase 6+) | NAT Gateway for now; Elastic IP when live trading activates | No                                   |

**Bottom line:** All three EC2 decisions can proceed with the recommended options, none are true blockers. The decisions don't change Phase 5's implementation work materially — they affect operational resilience and cost, not the integration itself.

---

## Next Steps

After reading this primer, run `/gsd:discuss-phase 5` and revisit the EC2 area to confirm:

1. Single primary EC2 for Phase 5 (standby CDK stub ready for Phase 6)
2. Auto-Recovery + IBC for application resilience (no ASG needed in Phase 5)
3. NAT Gateway for Phase 5 networking (Elastic IP deferred to Phase 6)

These confirmations will complete the EC2 section in CONTEXT.md and unblock Phase 5 planning.

---

_Created: 2026-03-24_
_Owner: Review before Phase 5 planning_
