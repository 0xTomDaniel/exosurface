# #333 verify-app routing smoke, 2026-12-17 UTC

Revision 46377669dbfdf4ef22848c6824fdd313d0a3ca25. Offline native bridge, owner and real Pi CLI, mock BB and loopback providers only.

Smoke: .agents/skills/verify-app/SKILL.md followed launch, doctor, drive and cleanup; doctor listed model-routing and matched the checkout.
Smoke: .agents/skills/verify-app/features/README.md used the model-routing row to select the feature file and scenario.
Smoke: .agents/skills/verify-app/features/model-routing.md drove that scenario and checked provider attempts, status and interruption against its instructions.
```sh
export GOMAXPROCS=2 NODE_OPTIONS=--max-old-space-size=1536 npm_config_offline=true
v=.agents/skills/verify-app/scripts/verify-app
mise exec -- "$v" launch
mise exec -- "$v" doctor
mise exec -- "$v" drive model-routing
mise exec -- "$v" cleanup
mise exec -- octo-feather-evidence read --repo . --criterion model-routing#acceptance-fallback --commit 4637766
```

Exit 0. Evidence record 20261217T042501Z-f34b2758 remained readable after cleanup removed run state.

Physical requests (Studio, Desk): limited (1,3), recovered (3,0), partial (1,0) with Studio interrupted, moderation (1,0). Successful plain-text turns include two same-provider corrections. Messages default high and override medium each (3,0); clipped Messages, disabled Baseten and unsupported sampled effort each (0,0); enabled Baseten (0,3).
