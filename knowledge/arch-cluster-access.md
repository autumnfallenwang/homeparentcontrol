---
name: arch-cluster-access
description: How to reach the k3s cluster and Argo CD from the Mac — SSH user, .arch.internal DNS, kubeconfig setup, and what OutOfSync means.
metadata:
  type: reference
---

The cluster is **k3s v1.35.4+k3s1** on `aaron-desktop-arch`, single control-plane node at
**192.168.1.163**. Verified reachable from the Mac on the home LAN, 2026-09-20.

## SSH

```bash
ssh aaronwang@192.168.1.163     # works with ~/.ssh/id_ed25519
```

⚠️ **The user is `aaronwang`, not `nicolewang`.** `~/.ssh/config` has a stale
`Host ubuntu → 192.168.1.163, User wangqiushi` entry left from before the Arch rebuild; it does not
work. Also note `hostname` is not installed on that box — use `uname -n`.

## `.arch.internal` resolves from the Mac — but per host, not by wildcard

⚠️ **Each hostname is registered individually on the router.** Verified 2026-09-20: all ten live
ingress hosts resolve to `192.168.1.163`, and any unregistered name — including
`homeparentcontrol.arch.internal` — returns **NXDOMAIN**. There is no `*.arch.internal` wildcard.

**A new app therefore needs two router DNS entries added by hand** (`<app>` and `<app>-api`), and
nothing in the GitOps chain does it. The failure mode is misleading: Argo reports Synced/Healthy,
the pods run, the Ingress exists, and the browser still says "server not found".

These work in a browser with no VPN and no `/etc/hosts` edit:

| | |
|---|---|
| `argocd.arch.internal` | Argo CD — sync status, diffs, manual sync |
| `grafana.arch.internal` | Grafana — logs from every app |
| `<app>.arch.internal` / `<app>-api.arch.internal` | each app's web and api |

This is why `homecal` abandoned `.arch.local`: `.local` is reserved for mDNS (RFC 6762), so clients
intercept it and never query a unicast resolver. `.internal` is ICANN-reserved for private use.

## kubectl from the Mac

`6443` is open from the LAN and the API server binds `*:6443`. There is a user-readable kubeconfig
on the box whose `server:` points at `127.0.0.1`, so it needs rewriting:

```bash
ssh aaronwang@192.168.1.163 'cat ~/.kube/config' \
  | sed 's|https://127.0.0.1:6443|https://192.168.1.163:6443|' > ~/.kube/config
chmod 600 ~/.kube/config
```

⚠️ That is a **cluster-admin credential on a portable laptop**. Use it read-mostly — deployment
happens by committing, never by `kubectl apply`.

## `OutOfSync` is real — look into it

Every app should show `Synced`. Until 2026-12-10 the db StatefulSets always showed `OutOfSync but
Healthy`: Kubernetes fills in `apiVersion` and `kind` on `volumeClaimTemplates`, and Argo CD's old
comparison counted that as drift. Argo CD now uses server-side diff (`controller.diff.server.side` in
arch-infra, `bootstrap/argocd`), so an `OutOfSync` that stays for more than a few minutes is a real
difference.

**The GitOps chain works.** `homework`'s `api.image.tag` was `137b16b93c4c…`, exactly its repo HEAD.

## ❌ There is no alerting in this cluster

`/etc/grafana/provisioning/alerting/` in the running Grafana pod is **empty** — no rules, no contact
points, no notifiers. Any of the three live apps could be silently broken with nothing to say so.
See [[corepack-runtime-download]] for the kind of failure that would go unnoticed.

Relevant to this project as **C6**, the gate on the whole health design, and as an input to D.2.
