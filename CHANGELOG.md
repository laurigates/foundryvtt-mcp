# Changelog

## [1.8.3](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.8.2...foundryvtt-mcp-v1.8.3) (2026-12-31)


### Bug Fixes

* **tools:** apply status effects to unlinked tokens ([#402](https://github.com/laurigates/foundryvtt-mcp/issues/402)) ([e5e7aee](https://github.com/laurigates/foundryvtt-mcp/commit/e5e7aeebb8f7af2627b2b1fb5e7bfde1f15c3761))

## [1.8.2](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.8.1...foundryvtt-mcp-v1.8.2) (2026-12-26)


### Bug Fixes

* **cache:** apply scene map note changes to the cached world ([#401](https://github.com/laurigates/foundryvtt-mcp/issues/401)) ([ca04ee8](https://github.com/laurigates/foundryvtt-mcp/commit/ca04ee8319713e9335b7278a6c97316d6d9bbf55))
* **cache:** apply v14 scene level changes to the cached world ([#400](https://github.com/laurigates/foundryvtt-mcp/issues/400)) ([6c64d7b](https://github.com/laurigates/foundryvtt-mcp/commit/6c64d7b99f48caacbcef94db9d2b640729133548))
* **tools:** name combatants after their token ([#403](https://github.com/laurigates/foundryvtt-mcp/issues/403)) ([53ea540](https://github.com/laurigates/foundryvtt-mcp/commit/53ea540428d93332534febeb4c7f84de6666ebd2))

## [1.8.1](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.8.0...foundryvtt-mcp-v1.8.1) (2026-12-24)


### Bug Fixes

* **deps:** bump axios to 1.22.0 for GHSA-26pv-57r2-4g6r ([#397](https://github.com/laurigates/foundryvtt-mcp/issues/397)) ([887ce10](https://github.com/laurigates/foundryvtt-mcp/commit/887ce103d985764ca29b0ebb48a2767aee861dd9))

## [1.8.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.7.2...foundryvtt-mcp-v1.8.0) (2026-12-22)


### Features

* **tools:** make diagnose_errors run real checks ([#386](https://github.com/laurigates/foundryvtt-mcp/issues/386)) ([231e60d](https://github.com/laurigates/foundryvtt-mcp/commit/231e60d3dcc6b8dd2d01270c27b096d11b696c46))


### Bug Fixes

* **actors:** show CR for NPCs and stop inventing ability scores ([#383](https://github.com/laurigates/foundryvtt-mcp/issues/383)) ([c6580ce](https://github.com/laurigates/foundryvtt-mcp/commit/c6580ceff7d6ee6e03027d59c87c07d122450b60))
* **auth:** use the session cookie Foundry returned on login ([#393](https://github.com/laurigates/foundryvtt-mcp/issues/393)) ([8edb832](https://github.com/laurigates/foundryvtt-mcp/commit/8edb832e3212ef0ffbfd6399003665d334fa67aa)), closes [#350](https://github.com/laurigates/foundryvtt-mcp/issues/350)
* **client:** apply the MCP's own writes to the cached world data ([#382](https://github.com/laurigates/foundryvtt-mcp/issues/382)) ([2d544e5](https://github.com/laurigates/foundryvtt-mcp/commit/2d544e568b3cb6533b0f659e325043227dfe66ac))
* **client:** log in again when a reconnected socket has lost its session ([#381](https://github.com/laurigates/foundryvtt-mcp/issues/381)) ([9133e8a](https://github.com/laurigates/foundryvtt-mcp/commit/9133e8ae69504f46cc244c0d86ec9f488eb63c95))
* **config:** reject out-of-range timeout, retry and TTL values ([#370](https://github.com/laurigates/foundryvtt-mcp/issues/370)) ([6c3b9c4](https://github.com/laurigates/foundryvtt-mcp/commit/6c3b9c485f9f732c070fc073d9d06efcfe7d61a8)), closes [#319](https://github.com/laurigates/foundryvtt-mcp/issues/319)
* **diagnostics:** let the bridge filter recent logs ([#390](https://github.com/laurigates/foundryvtt-mcp/issues/390)) ([0342c52](https://github.com/laurigates/foundryvtt-mcp/commit/0342c52a8a7840a8a8f2bbea8eedc027f24ebd18))
* **diagnostics:** name missing saves and a missing GM browser in fallback output ([#374](https://github.com/laurigates/foundryvtt-mcp/issues/374)) ([235a43a](https://github.com/laurigates/foundryvtt-mcp/commit/235a43afece3426b96b85844788de5dc768b145b))
* **diagnostics:** print the error rate as a percentage ([#373](https://github.com/laurigates/foundryvtt-mcp/issues/373)) ([138421e](https://github.com/laurigates/foundryvtt-mcp/commit/138421e60da493f05d8802fa554f92d598f07da8)), closes [#348](https://github.com/laurigates/foundryvtt-mcp/issues/348)
* **foundry:** stop declaring a dual-mode REST fallback the client never tries ([#375](https://github.com/laurigates/foundryvtt-mcp/issues/375)) ([8715c2e](https://github.com/laurigates/foundryvtt-mcp/commit/8715c2e64d6ab5aaf97160acee56ab79a1c23eb5)), closes [#332](https://github.com/laurigates/foundryvtt-mcp/issues/332)
* **resources:** offer only the resources the transport mode can serve ([#377](https://github.com/laurigates/foundryvtt-mcp/issues/377)) ([21f197c](https://github.com/laurigates/foundryvtt-mcp/commit/21f197cf8d7fad0e8a61056c392fd902c4c6d0a0))
* **scenes:** read lighting from the v13/v14 environment block ([#384](https://github.com/laurigates/foundryvtt-mcp/issues/384)) ([d28f6ca](https://github.com/laurigates/foundryvtt-mcp/commit/d28f6ca35950255023c6ce37844b40125a823e60)), closes [#344](https://github.com/laurigates/foundryvtt-mcp/issues/344) [#325](https://github.com/laurigates/foundryvtt-mcp/issues/325)
* **scripts:** support dual mode in test-connection and the setup wizard ([#388](https://github.com/laurigates/foundryvtt-mcp/issues/388)) ([da4baef](https://github.com/laurigates/foundryvtt-mcp/commit/da4baef396c3bb95ff077060520f97bc28d41b5e))
* **server:** exit when the client closes stdin ([#369](https://github.com/laurigates/foundryvtt-mcp/issues/369)) ([bf83707](https://github.com/laurigates/foundryvtt-mcp/commit/bf83707ec18f3a6fc7cee26b8b23aeb9b6d242e8)), closes [#317](https://github.com/laurigates/foundryvtt-mcp/issues/317)
* **tools:** describe the REST bridge as an augment, not a transport switch ([#378](https://github.com/laurigates/foundryvtt-mcp/issues/378)) ([11f62af](https://github.com/laurigates/foundryvtt-mcp/commit/11f62af2c80a7b235f5507bf47e65f762e196ca1)), closes [#334](https://github.com/laurigates/foundryvtt-mcp/issues/334)
* **tools:** name the updated item and describe null correctly in update_actor_item ([#392](https://github.com/laurigates/foundryvtt-mcp/issues/392)) ([0381c4e](https://github.com/laurigates/foundryvtt-mcp/commit/0381c4e15563801c9525fb9b37114c49633e60c4))

## [1.7.2](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.7.1...foundryvtt-mcp-v1.7.2) (2026-11-28)


### Bug Fixes

* **tools:** bound search limits to the bridge's 1..100 ([#352](https://github.com/laurigates/foundryvtt-mcp/issues/352)) ([8359667](https://github.com/laurigates/foundryvtt-mcp/commit/835966745fdd312175cf2c49705e229533de99b9))

## [1.7.1](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.7.0...foundryvtt-mcp-v1.7.1) (2026-11-26)


### Bug Fixes

* **diagnostics:** point at the released REST bridge manifest ([#345](https://github.com/laurigates/foundryvtt-mcp/issues/345)) ([2f1181e](https://github.com/laurigates/foundryvtt-mcp/commit/2f1181eb53f46e073d805b1487e8bdc224072548))

## [1.7.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.6.3...foundryvtt-mcp-v1.7.0) (2026-11-24)


### Features

* **transport:** dual mode, Socket.IO primary with optional REST bridge augment ([#330](https://github.com/laurigates/foundryvtt-mcp/issues/330)) ([72c0208](https://github.com/laurigates/foundryvtt-mcp/commit/72c0208d8e16236f4e988d97cce3394a4c083e77))

## [1.6.3](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.6.2...foundryvtt-mcp-v1.6.3) (2026-11-24)


### Bug Fixes

* **combat:** keep AC 0 when initializing combatants ([#320](https://github.com/laurigates/foundryvtt-mcp/issues/320)) ([78ab744](https://github.com/laurigates/foundryvtt-mcp/commit/78ab744fc526a52fed5ec730fdc180175d1c4a70)), closes [#292](https://github.com/laurigates/foundryvtt-mcp/issues/292)
* **config:** reject numeric env vars with trailing junk or decimals ([#314](https://github.com/laurigates/foundryvtt-mcp/issues/314)) ([4f1e1e1](https://github.com/laurigates/foundryvtt-mcp/commit/4f1e1e17ca0a450a8542420a017530e8d1fb857d)), closes [#293](https://github.com/laurigates/foundryvtt-mcp/issues/293)
* **diagnostics:** report a rejected FOUNDRY_API_KEY as an authentication failure ([#316](https://github.com/laurigates/foundryvtt-mcp/issues/316)) ([9e1a5b0](https://github.com/laurigates/foundryvtt-mcp/commit/9e1a5b0240f39bf2a99b4bfd687ed2285600e3c8)), closes [#301](https://github.com/laurigates/foundryvtt-mcp/issues/301)
* **search:** treat header/footer/nav/aside/main as block tags in search_world ([#313](https://github.com/laurigates/foundryvtt-mcp/issues/313)) ([4ba8d30](https://github.com/laurigates/foundryvtt-mcp/commit/4ba8d3029b4b660719d3732ff97199c189cf92e1)), closes [#302](https://github.com/laurigates/foundryvtt-mcp/issues/302)
* **socket:** handle the v14 side-effect ack and modifyDocumentBatch broadcast ([#326](https://github.com/laurigates/foundryvtt-mcp/issues/326)) ([81452f9](https://github.com/laurigates/foundryvtt-mcp/commit/81452f992f4edd450f9c1566ab3f6f9defc31a4d)), closes [#232](https://github.com/laurigates/foundryvtt-mcp/issues/232)

## [1.6.2](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.6.1...foundryvtt-mcp-v1.6.2) (2026-11-23)


### Bug Fixes

* **actors:** compute ability modifiers and level from dnd5e source data ([#309](https://github.com/laurigates/foundryvtt-mcp/issues/309)) ([8ecbdbc](https://github.com/laurigates/foundryvtt-mcp/commit/8ecbdbced98a70bad5fc560623321f9dbc7d4ba0)), closes [#308](https://github.com/laurigates/foundryvtt-mcp/issues/308)

## [1.6.1](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.6.0...foundryvtt-mcp-v1.6.1) (2026-11-23)


### Bug Fixes

* **auth:** send Origin header on POST /join for Foundry 14.369 ([#306](https://github.com/laurigates/foundryvtt-mcp/issues/306)) ([add53ef](https://github.com/laurigates/foundryvtt-mcp/commit/add53ef6a2373619820900434eff4c561a279b03)), closes [#305](https://github.com/laurigates/foundryvtt-mcp/issues/305)

## [1.6.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.5.5...foundryvtt-mcp-v1.6.0) (2026-11-22)


### Features

* extend search_world with full-text search across world documents ([#287](https://github.com/laurigates/foundryvtt-mcp/issues/287)) ([7c2a875](https://github.com/laurigates/foundryvtt-mcp/commit/7c2a8752e85c0073dccff6f5d43b56802da31431))


### Bug Fixes

* **config:** reject a cache maxSize below 1 ([#272](https://github.com/laurigates/foundryvtt-mcp/issues/272)) ([b640df0](https://github.com/laurigates/foundryvtt-mcp/commit/b640df06935580b074904ec69353b5d99cb7b4a8)), closes [#267](https://github.com/laurigates/foundryvtt-mcp/issues/267)
* **diagnostics:** fail the REST-mode dice check on a local fallback roll ([#274](https://github.com/laurigates/foundryvtt-mcp/issues/274)) ([22225d9](https://github.com/laurigates/foundryvtt-mcp/commit/22225d96ff7e3b43e0d7a818a774e1f8291141b0)), closes [#265](https://github.com/laurigates/foundryvtt-mcp/issues/265)
* filter MCP tools by transport and write availability ([#290](https://github.com/laurigates/foundryvtt-mcp/issues/290)) ([2be9f21](https://github.com/laurigates/foundryvtt-mcp/commit/2be9f21f188e3e073803964fc637831a9311c488))
* preserve zero HP and numeric actor stats in MCP responses ([#289](https://github.com/laurigates/foundryvtt-mcp/issues/289)) ([8dff4bc](https://github.com/laurigates/foundryvtt-mcp/commit/8dff4bc4850d43a6f49ea57b6cd72b46897f10ce))
* prevent false positives in REST API connection tests ([#288](https://github.com/laurigates/foundryvtt-mcp/issues/288)) ([fd3dede](https://github.com/laurigates/foundryvtt-mcp/commit/fd3dede9acb1c548086f0ba312f53ce975f566af))
* **scripts:** read searchActors() result shape and type-check scripts/ ([#273](https://github.com/laurigates/foundryvtt-mcp/issues/273)) ([8238503](https://github.com/laurigates/foundryvtt-mcp/commit/823850309144015f9a2629dec95a89615a2a2071)), closes [#266](https://github.com/laurigates/foundryvtt-mcp/issues/266)

## [1.5.5](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.5.4...foundryvtt-mcp-v1.5.5) (2026-11-18)


### Bug Fixes

* **deps:** declare @vitest/coverage-v8 so test-coverage runs ([#285](https://github.com/laurigates/foundryvtt-mcp/issues/285)) ([1b59ec4](https://github.com/laurigates/foundryvtt-mcp/commit/1b59ec4c710de9dff868e83b3474caa3d40f1632))
* **justfile:** call bun audit instead of removed bun pm audit ([#277](https://github.com/laurigates/foundryvtt-mcp/issues/277)) ([75a22de](https://github.com/laurigates/foundryvtt-mcp/commit/75a22de422d18cbba1da046336884829e88b722a))

## [1.5.4](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.5.3...foundryvtt-mcp-v1.5.4) (2026-11-14)


### Bug Fixes

* **auth:** pass FOUNDRY_SOCKET_PATH to Socket.IO as `path` ([#262](https://github.com/laurigates/foundryvtt-mcp/issues/262)) ([9fb9267](https://github.com/laurigates/foundryvtt-mcp/commit/9fb92675933f15a700abb6da70d9e66128880b22)), closes [#231](https://github.com/laurigates/foundryvtt-mcp/issues/231)
* **cache:** evict an empty-string LRU key instead of skipping it ([#268](https://github.com/laurigates/foundryvtt-mcp/issues/268)) ([28e1042](https://github.com/laurigates/foundryvtt-mcp/commit/28e1042fef0623ee61d8898d63c85a7400d1fa68)), closes [#264](https://github.com/laurigates/foundryvtt-mcp/issues/264)
* **cache:** order LRU eviction by access sequence, not wall-clock ms ([#259](https://github.com/laurigates/foundryvtt-mcp/issues/259)) ([ba0fca6](https://github.com/laurigates/foundryvtt-mcp/commit/ba0fca6b8a3819b5c47033c25eac2993939b3f6d)), closes [#258](https://github.com/laurigates/foundryvtt-mcp/issues/258)
* **ci:** take integration credentials from .env.integration only ([#263](https://github.com/laurigates/foundryvtt-mcp/issues/263)) ([7a3f8de](https://github.com/laurigates/foundryvtt-mcp/commit/7a3f8deec5a4221277e7ab27c041e4297267a190)), closes [#251](https://github.com/laurigates/foundryvtt-mcp/issues/251) [#183](https://github.com/laurigates/foundryvtt-mcp/issues/183)
* **client:** log and mark the local dice fallback when REST fails ([#269](https://github.com/laurigates/foundryvtt-mcp/issues/269)) ([dd486b6](https://github.com/laurigates/foundryvtt-mcp/commit/dd486b6e9747f832fe5203965132ad28458a00e2)), closes [#254](https://github.com/laurigates/foundryvtt-mcp/issues/254) [#230](https://github.com/laurigates/foundryvtt-mcp/issues/230)
* **client:** probe the REST module's /api/world instead of core /api/status ([#260](https://github.com/laurigates/foundryvtt-mcp/issues/260)) ([dd93471](https://github.com/laurigates/foundryvtt-mcp/commit/dd934719d0f7fb3681051d74c6a119b3754ec817)), closes [#230](https://github.com/laurigates/foundryvtt-mcp/issues/230)
* **deps:** clear the bun audit advisories and ignore the typedoc minimatch one ([#256](https://github.com/laurigates/foundryvtt-mcp/issues/256)) ([c150ae7](https://github.com/laurigates/foundryvtt-mcp/commit/c150ae75ba817643a5e8cf5c36e9718ffe87d7cb)), closes [#247](https://github.com/laurigates/foundryvtt-mcp/issues/247) [#240](https://github.com/laurigates/foundryvtt-mcp/issues/240)
* **justfile:** use portable sed -i.bak so env-setup runs on Linux ([#234](https://github.com/laurigates/foundryvtt-mcp/issues/234)) ([e93c2fe](https://github.com/laurigates/foundryvtt-mcp/commit/e93c2fe835e0dd7bce04fd7c9f2aea52945eb0d1))
* **scripts:** decide "REST module works" via probeRestModule, not core /api/status ([#270](https://github.com/laurigates/foundryvtt-mcp/issues/270)) ([8e95bb7](https://github.com/laurigates/foundryvtt-mcp/commit/8e95bb7e82e61a08766ac833c9fbfd634b2361cd)), closes [#255](https://github.com/laurigates/foundryvtt-mcp/issues/255) [#230](https://github.com/laurigates/foundryvtt-mcp/issues/230)

## [1.5.3](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.5.2...foundryvtt-mcp-v1.5.3) (2026-09-04)


### Bug Fixes

* **auth:** send the join user id under both key spellings ([#227](https://github.com/laurigates/foundryvtt-mcp/issues/227)) ([010b005](https://github.com/laurigates/foundryvtt-mcp/commit/010b00516f29742f2a98932fa5f4e22c274279b6)), closes [#222](https://github.com/laurigates/foundryvtt-mcp/issues/222)
* **deps:** raise the fast-uri and qs overrides to their patched versions ([#229](https://github.com/laurigates/foundryvtt-mcp/issues/229)) ([e45e070](https://github.com/laurigates/foundryvtt-mcp/commit/e45e070eb2cc2f17602267d52d4ecad596706174))
* **mcp:** launch PAL via uvx from PyPI ([#224](https://github.com/laurigates/foundryvtt-mcp/issues/224)) ([2ee9aff](https://github.com/laurigates/foundryvtt-mcp/commit/2ee9affeeac2c46096f447dbcffbde3e88f438ea))

## [1.5.2](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.5.1...foundryvtt-mcp-v1.5.2) (2026-08-23)


### Bug Fixes

* **client:** follow the socket back up on reconnect instead of latching off ([8d7c029](https://github.com/laurigates/foundryvtt-mcp/commit/8d7c02969cc1183f5b7e52e3b9f6309eada004f1))
* **client:** report connection liveness from the socket, not a latched flag ([f22c464](https://github.com/laurigates/foundryvtt-mcp/commit/f22c464a60b62a0f091f5f8e8734b17695662df6)), closes [#217](https://github.com/laurigates/foundryvtt-mcp/issues/217)
* **client:** stop latching REST liveness on the connect probe ([e0e258f](https://github.com/laurigates/foundryvtt-mcp/commit/e0e258fe3d33448261d03370392853704710ae83))
* **combat:** derive started-ness instead of a field Foundry never sends ([e44dba4](https://github.com/laurigates/foundryvtt-mcp/commit/e44dba4fd44c91f5abf735f033d181f75d98e1a4))
* **combat:** index Combat#turn against the initiative-sorted turn order ([c55c205](https://github.com/laurigates/foundryvtt-mcp/commit/c55c2053466e73d863b52e7076320bab22ffb347)), closes [#214](https://github.com/laurigates/foundryvtt-mcp/issues/214)
* **combat:** re-anchor Combat#turn after set_initiative ([b1f2a8a](https://github.com/laurigates/foundryvtt-mcp/commit/b1f2a8aacfadc10310a1fff81188c83211c04a77)), closes [#214](https://github.com/laurigates/foundryvtt-mcp/issues/214)
* **diagnostics:** render search_logs results and wire level/limit ([a769e86](https://github.com/laurigates/foundryvtt-mcp/commit/a769e86414dc17fe0350684ae826f435dcaec0dd)), closes [#215](https://github.com/laurigates/foundryvtt-mcp/issues/215)
* **diagnostics:** report health from the fields the schema defines ([9895df6](https://github.com/laurigates/foundryvtt-mcp/commit/9895df64804bf80f1dfa5b97ef4dac0e0a8df32d)), closes [#216](https://github.com/laurigates/foundryvtt-mcp/issues/216)
* **diagnostics:** show when the world section is a stale snapshot ([5acae4d](https://github.com/laurigates/foundryvtt-mcp/commit/5acae4d32dfbd9d76abffedf4fd932e6b7cac206))
* **dice:** parse whole dice formulas instead of dropping what the regex missed ([f34ed0d](https://github.com/laurigates/foundryvtt-mcp/commit/f34ed0dd9383eeb523aeee2bd88da580b4afe6de)), closes [#219](https://github.com/laurigates/foundryvtt-mcp/issues/219)
* **dice:** validate per transport so REST keeps Foundry's grammar ([5c2565a](https://github.com/laurigates/foundryvtt-mcp/commit/5c2565a528eb238a11cc605fdc56bbcddca789f7))
* **dice:** validate the REST roll response instead of reading it off any ([e5754f8](https://github.com/laurigates/foundryvtt-mcp/commit/e5754f84c50bfa3fbccd0235be04d06020269f0b))
* **resources:** emit foundry://combat combatants in turn order ([48fb30b](https://github.com/laurigates/foundryvtt-mcp/commit/48fb30bfa939a10f8698595a96cea292badb6edd))
* **users:** track live presence from the userActivity socket event ([269d476](https://github.com/laurigates/foundryvtt-mcp/commit/269d476a0174234231049b859d122559a2cb1cc5)), closes [#218](https://github.com/laurigates/foundryvtt-mcp/issues/218)

## [1.5.1](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.5.0...foundryvtt-mcp-v1.5.1) (2026-08-18)


### Bug Fixes

* **auth:** send the Foundry session as a Cookie header, and load .env before config ([#210](https://github.com/laurigates/foundryvtt-mcp/issues/210)) ([b3fd356](https://github.com/laurigates/foundryvtt-mcp/commit/b3fd356bd66578bc1d8d228264f1770dd323dbb4))

## [1.5.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.4.1...foundryvtt-mcp-v1.5.0) (2026-08-11)


### Features

* **foundry:** keep worldData live and add journal visibility ([#208](https://github.com/laurigates/foundryvtt-mcp/issues/208)) ([e4e2548](https://github.com/laurigates/foundryvtt-mcp/commit/e4e2548764c751b5f29269ff2c97f5d00dc99cfe))
* **tools:** add create_journal_entry write tool ([317f708](https://github.com/laurigates/foundryvtt-mcp/commit/317f708045c5cef70b006148cf571b326d046e9e))


### Bug Fixes

* **ci:** clear dependency-audit advisories and stop failing CI on absent secrets ([#209](https://github.com/laurigates/foundryvtt-mcp/issues/209)) ([682fbdc](https://github.com/laurigates/foundryvtt-mcp/commit/682fbdcc06647a7946c05f50bda1f0711e57b72c))
* **tools:** set explicit page sort on create_journal_entry ([0ca9253](https://github.com/laurigates/foundryvtt-mcp/commit/0ca9253fb1f9a8d1582699ad71f84cb8a34a944c))

## [1.4.1](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.4.0...foundryvtt-mcp-v1.4.1) (2026-07-17)


### Bug Fixes

* **scripts:** report REST 404s as missing endpoints, not degraded state ([#196](https://github.com/laurigates/foundryvtt-mcp/issues/196)) ([db2735e](https://github.com/laurigates/foundryvtt-mcp/commit/db2735e522a75006fc7f4ccd86019d91f75bcef6))

## [1.4.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.3.0...foundryvtt-mcp-v1.4.0) (2026-07-01)


### Features

* **combat:** add start_combat and skip defeated combatants in next_turn ([#191](https://github.com/laurigates/foundryvtt-mcp/issues/191)) ([9c43807](https://github.com/laurigates/foundryvtt-mcp/commit/9c43807ce5fb182bbc6a38cd97631b496bbee633))


### Bug Fixes

* **mcp:** correct transport drift and repair test-connection script ([#193](https://github.com/laurigates/foundryvtt-mcp/issues/193)) ([df0b89e](https://github.com/laurigates/foundryvtt-mcp/commit/df0b89ec1f0d2e4a2bac71cc290c0db173a1ff56))

## [1.3.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.2.1...foundryvtt-mcp-v1.3.0) (2026-06-21)


### Features

* **tools:** token manipulation write tools (move_token, apply_status_effect) ([#187](https://github.com/laurigates/foundryvtt-mcp/issues/187)) ([38c7e66](https://github.com/laurigates/foundryvtt-mcp/commit/38c7e66082e713b395a92b4010149dd77a7810c7))

## [1.2.1](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.2.0...foundryvtt-mcp-v1.2.1) (2026-06-21)


### Bug Fixes

* **deps:** resolve bun audit vulnerabilities via transitive overrides ([#179](https://github.com/laurigates/foundryvtt-mcp/issues/179)) ([82dced1](https://github.com/laurigates/foundryvtt-mcp/commit/82dced106c1f00923b326b66e5f2249037647c7a))

## [1.2.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.1.0...foundryvtt-mcp-v1.2.0) (2026-06-20)


### Features

* **tools:** combat control write tools (next_turn, end_combat, set_initiative) ([#175](https://github.com/laurigates/foundryvtt-mcp/issues/175)) ([eb8a531](https://github.com/laurigates/foundryvtt-mcp/commit/eb8a5317a907582a2eb95b2d5b25fcd8314f1718))

## [1.1.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.0.1...foundryvtt-mcp-v1.1.0) (2026-06-02)


### Features

* **diagnostics:** implement get_recent_logs filters; mark diagnose_errors as stub ([#151](https://github.com/laurigates/foundryvtt-mcp/issues/151)) ([09e8b05](https://github.com/laurigates/foundryvtt-mcp/commit/09e8b05f9c19d95ff5e8632882d3df9047987b88))
* **tools:** actor item CRUD, attribute mutation & compendium search ([#142](https://github.com/laurigates/foundryvtt-mcp/issues/142), [#143](https://github.com/laurigates/foundryvtt-mcp/issues/143), [#144](https://github.com/laurigates/foundryvtt-mcp/issues/144)) ([#158](https://github.com/laurigates/foundryvtt-mcp/issues/158)) ([f28d9bd](https://github.com/laurigates/foundryvtt-mcp/commit/f28d9bd6462380cf09a39c3d5b2c14cbcb75b56d))


### Bug Fixes

* **auth:** match bracketed IPv6 [::1] loopback in plaintext-HTTP guard ([#167](https://github.com/laurigates/foundryvtt-mcp/issues/167)) ([273447c](https://github.com/laurigates/foundryvtt-mcp/commit/273447c1a655099ed5253cd6bbccb1d4a5c568b2))
* **chat:** clamp get_chat_messages limit at 100 ([#149](https://github.com/laurigates/foundryvtt-mcp/issues/149)) ([5e125cd](https://github.com/laurigates/foundryvtt-mcp/commit/5e125cde9296ed0792c762dc78633f21daf93f22))
* **ci:** fail fast on missing FoundryVTT secrets and always upload logs ([#147](https://github.com/laurigates/foundryvtt-mcp/issues/147)) ([8cd0f57](https://github.com/laurigates/foundryvtt-mcp/commit/8cd0f575f38497904be815a3a7bb955bfcfaf191))
* **ci:** replace audit-ci with bun audit in security workflow ([59e6809](https://github.com/laurigates/foundryvtt-mcp/commit/59e68094c6d68ffda5cf8b86e07c46375a59a285))
* **client:** clean up world listener on refreshWorldData timeout ([#150](https://github.com/laurigates/foundryvtt-mcp/issues/150)) ([1af305c](https://github.com/laurigates/foundryvtt-mcp/commit/1af305cdcaa6ff49e4bda080d73f18f77b76eccd))

## [1.0.1](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v1.0.0...foundryvtt-mcp-v1.0.1) (2026-03-13)


### Bug Fixes

* use brace-wrapped env var syntax in MCP config ([#119](https://github.com/laurigates/foundryvtt-mcp/issues/119)) ([6708348](https://github.com/laurigates/foundryvtt-mcp/commit/6708348c017c3cc314ad3bafd0de057aea170042))

## [1.0.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundryvtt-mcp-v0.11.0...foundryvtt-mcp-v1.0.0) (2026-03-07)


### ⚠ BREAKING CHANGES

* The foundry-local-rest-api module has been moved to its own repository to improve focus and enable independent versioning.

### Features

* Add Foundry Local REST API module ([7f8383a](https://github.com/laurigates/foundryvtt-mcp/commit/7f8383a9b54b3c374d960aad7f97b0b5ecff7d6d))
* add FoundryVTT v13 compatibility and API key configuration UI ([#20](https://github.com/laurigates/foundryvtt-mcp/issues/20)) ([c61559f](https://github.com/laurigates/foundryvtt-mcp/commit/c61559f758a14f4e1bb0d756b88758c10f120760))
* add serena-mcp configuration and Claude plugin setup ([#88](https://github.com/laurigates/foundryvtt-mcp/issues/88)) ([14bbdad](https://github.com/laurigates/foundryvtt-mcp/commit/14bbdade589afc4ff47348482797516960dd890f))
* Bump module version to 0.7.0 ([#27](https://github.com/laurigates/foundryvtt-mcp/issues/27)) ([cf1a38b](https://github.com/laurigates/foundryvtt-mcp/commit/cf1a38bde8b582833afcedae52dcce37929b2eb1))
* **ci:** migrate to npm trusted publishing (OIDC) ([#113](https://github.com/laurigates/foundryvtt-mcp/issues/113)) ([cf64b93](https://github.com/laurigates/foundryvtt-mcp/commit/cf64b93a3f407e58b5e57fff95293126051e53a5))
* **core:** refactor MCP server architecture with proper Socket.IO authentication ([#89](https://github.com/laurigates/foundryvtt-mcp/issues/89)) ([2e7640d](https://github.com/laurigates/foundryvtt-mcp/commit/2e7640d0f5e0b6e826a9804dca3bee0607d419de)), closes [#82](https://github.com/laurigates/foundryvtt-mcp/issues/82)
* extract foundry-local-rest-api module to standalone repository ([#84](https://github.com/laurigates/foundryvtt-mcp/issues/84)) ([4aae7d9](https://github.com/laurigates/foundryvtt-mcp/commit/4aae7d9e9ec73f3e8b886d020d9e42355c404313))
* **foundry-local-rest-api:** add local REST API module for FoundryVTT ([ad8b506](https://github.com/laurigates/foundryvtt-mcp/commit/ad8b5060ca231ffefa389cad1e6c8f68f4a4e069))
* improve UX with setup wizard, diagnostics, and enhanced error handling ([#34](https://github.com/laurigates/foundryvtt-mcp/issues/34)) ([92ba522](https://github.com/laurigates/foundryvtt-mcp/commit/92ba5225abd1b7519d8401596112171e8324b3d2))
* **justfile:** add npm-token and publish-dry-run recipes ([#111](https://github.com/laurigates/foundryvtt-mcp/issues/111)) ([39a41f7](https://github.com/laurigates/foundryvtt-mcp/commit/39a41f7c481695cf363eb0952ed013bb339c5c5c))
* modernize tool system with schema validation, caching, and enhanced WebSocket events ([#79](https://github.com/laurigates/foundryvtt-mcp/issues/79)) ([dbbfc9f](https://github.com/laurigates/foundryvtt-mcp/commit/dbbfc9f0670f8dbbfd14c53b9a63f1edb712caac))
* rename package to foundryvtt-mcp and add bin entry ([#114](https://github.com/laurigates/foundryvtt-mcp/issues/114)) ([fdc5b60](https://github.com/laurigates/foundryvtt-mcp/commit/fdc5b60000f0ca6602995f6eb3497b91065b6437))
* **test:** add integration test suite with real FoundryVTT container ([#92](https://github.com/laurigates/foundryvtt-mcp/issues/92)) ([b5c168e](https://github.com/laurigates/foundryvtt-mcp/commit/b5c168e7893f32a531a5f3bb8f9a78b02b1871ab))
* **test:** comprehensive E2E testing framework and development tooling + type safety improvements ([#74](https://github.com/laurigates/foundryvtt-mcp/issues/74)) ([0a4c856](https://github.com/laurigates/foundryvtt-mcp/commit/0a4c856b76c6fcec5e2dad3675c684df0ed7f353))


### Bug Fixes

* **author:** update author email ([#12](https://github.com/laurigates/foundryvtt-mcp/issues/12)) ([06e3895](https://github.com/laurigates/foundryvtt-mcp/commit/06e38952cce20a6517725f4a6dc7bbdf9c044661))
* **config:** replace hardcoded port 30000 with proper URL handling for reverse proxy setups ([#67](https://github.com/laurigates/foundryvtt-mcp/issues/67)) ([f6e219a](https://github.com/laurigates/foundryvtt-mcp/commit/f6e219a0dc0d2effe31f52462e67593f16da140e))
* improve config layout ([#40](https://github.com/laurigates/foundryvtt-mcp/issues/40)) ([f6496e2](https://github.com/laurigates/foundryvtt-mcp/commit/f6496e295345eed2b1203a630a482797f1f6d16d))
* resolve integration test timeouts by adding missing apiKey configuration ([#53](https://github.com/laurigates/foundryvtt-mcp/issues/53)) ([0a46713](https://github.com/laurigates/foundryvtt-mcp/commit/0a46713d72311c0542a19336f2b90186d394ee08))
* resolve integration test timeouts by adding missing apiKey configuration ([#60](https://github.com/laurigates/foundryvtt-mcp/issues/60)) ([d59dba7](https://github.com/laurigates/foundryvtt-mcp/commit/d59dba72a161ee8fcf500797c144469e7061a866))
* resolve integration test timeouts by adding missing apiKey configuration ([#62](https://github.com/laurigates/foundryvtt-mcp/issues/62)) ([a720211](https://github.com/laurigates/foundryvtt-mcp/commit/a720211a5538e9c295c73fe9568a739141b596e2))
* resolve issue [#43](https://github.com/laurigates/foundryvtt-mcp/issues/43) - FoundryClient connection lifecycle ([#46](https://github.com/laurigates/foundryvtt-mcp/issues/46)) ([9c315d6](https://github.com/laurigates/foundryvtt-mcp/commit/9c315d6a1ff1b38de7b537a900ef3bdff197d4b9))
* resolve issue [#43](https://github.com/laurigates/foundryvtt-mcp/issues/43) - FoundryClient connection lifecycle ([#55](https://github.com/laurigates/foundryvtt-mcp/issues/55)) ([b10b5eb](https://github.com/laurigates/foundryvtt-mcp/commit/b10b5eb510316e42efc56f8be9d6837982b584a4))
* resolve issue [#44](https://github.com/laurigates/foundryvtt-mcp/issues/44) - WebSocket functionality not working properly ([#48](https://github.com/laurigates/foundryvtt-mcp/issues/48)) ([ae93be9](https://github.com/laurigates/foundryvtt-mcp/commit/ae93be918ce0f281f942bad292dda45eac37c8a7))
* resolve issue [#44](https://github.com/laurigates/foundryvtt-mcp/issues/44) - WebSocket functionality not working properly ([#56](https://github.com/laurigates/foundryvtt-mcp/issues/56)) ([629e1df](https://github.com/laurigates/foundryvtt-mcp/commit/629e1df67a5ebf9e237662383d6a92afdd1903c2))
* resolve issue [#45](https://github.com/laurigates/foundryvtt-mcp/issues/45) - API retry mechanism not working ([#50](https://github.com/laurigates/foundryvtt-mcp/issues/50)) ([a22e478](https://github.com/laurigates/foundryvtt-mcp/commit/a22e4780df11031e3536f99ea127195b3c0a992e))
* resolve issue [#45](https://github.com/laurigates/foundryvtt-mcp/issues/45) - API retry mechanism not working ([#58](https://github.com/laurigates/foundryvtt-mcp/issues/58)) ([3050ad0](https://github.com/laurigates/foundryvtt-mcp/commit/3050ad086d599aacb9aa275797da494ee83592a1))
* resolve test failures and improve error handling ([#63](https://github.com/laurigates/foundryvtt-mcp/issues/63)) ([ca8d01f](https://github.com/laurigates/foundryvtt-mcp/commit/ca8d01f8039ce3493c08b96b27f8df9e7aa53e31))
* resolve test failures and security vulnerabilities ([#71](https://github.com/laurigates/foundryvtt-mcp/issues/71)) ([6a4f79e](https://github.com/laurigates/foundryvtt-mcp/commit/6a4f79e1be5a33cebb074be71db0d275cd4c49e3))
* Update module metadata and URLs ([#9](https://github.com/laurigates/foundryvtt-mcp/issues/9)) ([06aeed4](https://github.com/laurigates/foundryvtt-mcp/commit/06aeed46e584ba4c68762934110ea22a6566c5fb))
* update README to document comprehensive diagnostics functionality ([#18](https://github.com/laurigates/foundryvtt-mcp/issues/18)) ([66a48ec](https://github.com/laurigates/foundryvtt-mcp/commit/66a48ecfcfce00f8a80698b47fa45c8f36f6b27f))
* update release-please workflow permissions and configuration ([#4](https://github.com/laurigates/foundryvtt-mcp/issues/4)) ([e7528db](https://github.com/laurigates/foundryvtt-mcp/commit/e7528db011e4de1d02020769abf65fb711f8ac12))
* update release-please workflow permissions and configuration ([#5](https://github.com/laurigates/foundryvtt-mcp/issues/5)) ([7e2ea4f](https://github.com/laurigates/foundryvtt-mcp/commit/7e2ea4f9d8bf6a6d3a1dce866e3f487110b00a53))
* update workflow tag patterns for single package ([#32](https://github.com/laurigates/foundryvtt-mcp/issues/32)) ([7158369](https://github.com/laurigates/foundryvtt-mcp/commit/7158369b7a4de1e4cc94380a7773a81b69617f09))
* workflow trigger tags ([#36](https://github.com/laurigates/foundryvtt-mcp/issues/36)) ([f60c84d](https://github.com/laurigates/foundryvtt-mcp/commit/f60c84d69bf042149124124e08808fb9504f5efb))

## [0.11.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.10.0...foundry-mcp-server-v0.11.0) (2025-08-03)


### Features

* modernize tool system with schema validation, caching, and enhanced WebSocket events ([#79](https://github.com/laurigates/foundryvtt-mcp/issues/79)) ([dbbfc9f](https://github.com/laurigates/foundryvtt-mcp/commit/dbbfc9f0670f8dbbfd14c53b9a63f1edb712caac))

## [0.10.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.11...foundry-mcp-server-v0.10.0) (2025-07-12)


### Features

* **test:** comprehensive E2E testing framework and development tooling + type safety improvements ([#74](https://github.com/laurigates/foundryvtt-mcp/issues/74)) ([0a4c856](https://github.com/laurigates/foundryvtt-mcp/commit/0a4c856b76c6fcec5e2dad3675c684df0ed7f353))

## [0.9.11](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.10...foundry-mcp-server-v0.9.11) (2025-07-10)


### Bug Fixes

* resolve test failures and security vulnerabilities ([#71](https://github.com/laurigates/foundryvtt-mcp/issues/71)) ([6a4f79e](https://github.com/laurigates/foundryvtt-mcp/commit/6a4f79e1be5a33cebb074be71db0d275cd4c49e3))

## [0.9.10](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.9...foundry-mcp-server-v0.9.10) (2025-07-09)


### Bug Fixes

* **config:** replace hardcoded port 30000 with proper URL handling for reverse proxy setups ([#67](https://github.com/laurigates/foundryvtt-mcp/issues/67)) ([f6e219a](https://github.com/laurigates/foundryvtt-mcp/commit/f6e219a0dc0d2effe31f52462e67593f16da140e))

## [0.9.9](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.8...foundry-mcp-server-v0.9.9) (2025-07-07)


### Bug Fixes

* resolve integration test timeouts by adding missing apiKey configuration ([#62](https://github.com/laurigates/foundryvtt-mcp/issues/62)) ([a720211](https://github.com/laurigates/foundryvtt-mcp/commit/a720211a5538e9c295c73fe9568a739141b596e2))
* resolve test failures and improve error handling ([#63](https://github.com/laurigates/foundryvtt-mcp/issues/63)) ([ca8d01f](https://github.com/laurigates/foundryvtt-mcp/commit/ca8d01f8039ce3493c08b96b27f8df9e7aa53e31))

## [0.9.8](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.7...foundry-mcp-server-v0.9.8) (2025-07-06)


### Bug Fixes

* resolve integration test timeouts by adding missing apiKey configuration ([#60](https://github.com/laurigates/foundryvtt-mcp/issues/60)) ([d59dba7](https://github.com/laurigates/foundryvtt-mcp/commit/d59dba72a161ee8fcf500797c144469e7061a866))

## [0.9.7](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.6...foundry-mcp-server-v0.9.7) (2025-07-05)


### Bug Fixes

* resolve issue [#45](https://github.com/laurigates/foundryvtt-mcp/issues/45) - API retry mechanism not working ([#58](https://github.com/laurigates/foundryvtt-mcp/issues/58)) ([3050ad0](https://github.com/laurigates/foundryvtt-mcp/commit/3050ad086d599aacb9aa275797da494ee83592a1))

## [0.9.6](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.5...foundry-mcp-server-v0.9.6) (2025-07-05)


### Bug Fixes

* resolve integration test timeouts by adding missing apiKey configuration ([#53](https://github.com/laurigates/foundryvtt-mcp/issues/53)) ([0a46713](https://github.com/laurigates/foundryvtt-mcp/commit/0a46713d72311c0542a19336f2b90186d394ee08))
* resolve issue [#43](https://github.com/laurigates/foundryvtt-mcp/issues/43) - FoundryClient connection lifecycle ([#55](https://github.com/laurigates/foundryvtt-mcp/issues/55)) ([b10b5eb](https://github.com/laurigates/foundryvtt-mcp/commit/b10b5eb510316e42efc56f8be9d6837982b584a4))
* resolve issue [#44](https://github.com/laurigates/foundryvtt-mcp/issues/44) - WebSocket functionality not working properly ([#56](https://github.com/laurigates/foundryvtt-mcp/issues/56)) ([629e1df](https://github.com/laurigates/foundryvtt-mcp/commit/629e1df67a5ebf9e237662383d6a92afdd1903c2))

## [0.9.5](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.4...foundry-mcp-server-v0.9.5) (2025-07-05)


### Bug Fixes

* resolve issue [#45](https://github.com/laurigates/foundryvtt-mcp/issues/45) - API retry mechanism not working ([#50](https://github.com/laurigates/foundryvtt-mcp/issues/50)) ([a22e478](https://github.com/laurigates/foundryvtt-mcp/commit/a22e4780df11031e3536f99ea127195b3c0a992e))

## [0.9.4](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.3...foundry-mcp-server-v0.9.4) (2025-07-05)


### Bug Fixes

* resolve issue [#44](https://github.com/laurigates/foundryvtt-mcp/issues/44) - WebSocket functionality not working properly ([#48](https://github.com/laurigates/foundryvtt-mcp/issues/48)) ([ae93be9](https://github.com/laurigates/foundryvtt-mcp/commit/ae93be918ce0f281f942bad292dda45eac37c8a7))

## [0.9.3](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.2...foundry-mcp-server-v0.9.3) (2025-07-05)


### Bug Fixes

* resolve issue [#43](https://github.com/laurigates/foundryvtt-mcp/issues/43) - FoundryClient connection lifecycle ([#46](https://github.com/laurigates/foundryvtt-mcp/issues/46)) ([9c315d6](https://github.com/laurigates/foundryvtt-mcp/commit/9c315d6a1ff1b38de7b537a900ef3bdff197d4b9))

## [0.9.2](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.1...foundry-mcp-server-v0.9.2) (2025-06-24)


### Bug Fixes

* improve config layout ([#40](https://github.com/laurigates/foundryvtt-mcp/issues/40)) ([f6496e2](https://github.com/laurigates/foundryvtt-mcp/commit/f6496e295345eed2b1203a630a482797f1f6d16d))

## [0.9.1](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.9.0...foundry-mcp-server-v0.9.1) (2025-06-24)


### Bug Fixes

* workflow trigger tags ([#36](https://github.com/laurigates/foundryvtt-mcp/issues/36)) ([f60c84d](https://github.com/laurigates/foundryvtt-mcp/commit/f60c84d69bf042149124124e08808fb9504f5efb))

## [0.9.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.8.1...foundry-mcp-server-v0.9.0) (2025-06-24)


### Features

* Add Foundry Local REST API module ([7f8383a](https://github.com/laurigates/foundryvtt-mcp/commit/7f8383a9b54b3c374d960aad7f97b0b5ecff7d6d))
* add FoundryVTT v13 compatibility and API key configuration UI ([#20](https://github.com/laurigates/foundryvtt-mcp/issues/20)) ([c61559f](https://github.com/laurigates/foundryvtt-mcp/commit/c61559f758a14f4e1bb0d756b88758c10f120760))
* Bump module version to 0.7.0 ([#27](https://github.com/laurigates/foundryvtt-mcp/issues/27)) ([cf1a38b](https://github.com/laurigates/foundryvtt-mcp/commit/cf1a38bde8b582833afcedae52dcce37929b2eb1))
* **foundry-local-rest-api:** add local REST API module for FoundryVTT ([ad8b506](https://github.com/laurigates/foundryvtt-mcp/commit/ad8b5060ca231ffefa389cad1e6c8f68f4a4e069))
* improve UX with setup wizard, diagnostics, and enhanced error handling ([#34](https://github.com/laurigates/foundryvtt-mcp/issues/34)) ([92ba522](https://github.com/laurigates/foundryvtt-mcp/commit/92ba5225abd1b7519d8401596112171e8324b3d2))


### Bug Fixes

* **author:** update author email ([#12](https://github.com/laurigates/foundryvtt-mcp/issues/12)) ([06e3895](https://github.com/laurigates/foundryvtt-mcp/commit/06e38952cce20a6517725f4a6dc7bbdf9c044661))
* Update module metadata and URLs ([#9](https://github.com/laurigates/foundryvtt-mcp/issues/9)) ([06aeed4](https://github.com/laurigates/foundryvtt-mcp/commit/06aeed46e584ba4c68762934110ea22a6566c5fb))
* update README to document comprehensive diagnostics functionality ([#18](https://github.com/laurigates/foundryvtt-mcp/issues/18)) ([66a48ec](https://github.com/laurigates/foundryvtt-mcp/commit/66a48ecfcfce00f8a80698b47fa45c8f36f6b27f))
* update release-please workflow permissions and configuration ([#4](https://github.com/laurigates/foundryvtt-mcp/issues/4)) ([e7528db](https://github.com/laurigates/foundryvtt-mcp/commit/e7528db011e4de1d02020769abf65fb711f8ac12))
* update release-please workflow permissions and configuration ([#5](https://github.com/laurigates/foundryvtt-mcp/issues/5)) ([7e2ea4f](https://github.com/laurigates/foundryvtt-mcp/commit/7e2ea4f9d8bf6a6d3a1dce866e3f487110b00a53))
* update workflow tag patterns for single package ([#32](https://github.com/laurigates/foundryvtt-mcp/issues/32)) ([7158369](https://github.com/laurigates/foundryvtt-mcp/commit/7158369b7a4de1e4cc94380a7773a81b69617f09))

## [0.7.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.6.0...foundry-mcp-server-v0.7.0) (2025-06-23)


### Features

* Add Foundry Local REST API module ([7f8383a](https://github.com/laurigates/foundryvtt-mcp/commit/7f8383a9b54b3c374d960aad7f97b0b5ecff7d6d))
* add FoundryVTT v13 compatibility and API key configuration UI ([#20](https://github.com/laurigates/foundryvtt-mcp/issues/20)) ([c61559f](https://github.com/laurigates/foundryvtt-mcp/commit/c61559f758a14f4e1bb0d756b88758c10f120760))
* **foundry-local-rest-api:** add local REST API module for FoundryVTT ([ad8b506](https://github.com/laurigates/foundryvtt-mcp/commit/ad8b5060ca231ffefa389cad1e6c8f68f4a4e069))


### Bug Fixes

* **author:** update author email ([#12](https://github.com/laurigates/foundryvtt-mcp/issues/12)) ([06e3895](https://github.com/laurigates/foundryvtt-mcp/commit/06e38952cce20a6517725f4a6dc7bbdf9c044661))
* Update module metadata and URLs ([#9](https://github.com/laurigates/foundryvtt-mcp/issues/9)) ([06aeed4](https://github.com/laurigates/foundryvtt-mcp/commit/06aeed46e584ba4c68762934110ea22a6566c5fb))
* update README to document comprehensive diagnostics functionality ([#18](https://github.com/laurigates/foundryvtt-mcp/issues/18)) ([66a48ec](https://github.com/laurigates/foundryvtt-mcp/commit/66a48ecfcfce00f8a80698b47fa45c8f36f6b27f))
* update release-please workflow permissions and configuration ([#4](https://github.com/laurigates/foundryvtt-mcp/issues/4)) ([e7528db](https://github.com/laurigates/foundryvtt-mcp/commit/e7528db011e4de1d02020769abf65fb711f8ac12))
* update release-please workflow permissions and configuration ([#5](https://github.com/laurigates/foundryvtt-mcp/issues/5)) ([7e2ea4f](https://github.com/laurigates/foundryvtt-mcp/commit/7e2ea4f9d8bf6a6d3a1dce866e3f487110b00a53))

## [0.5.1](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.5.0...foundry-mcp-server-v0.5.1) (2025-06-23)


### Miscellaneous

* release main ([#23](https://github.com/laurigates/foundryvtt-mcp/issues/23)) ([bcf3d60](https://github.com/laurigates/foundryvtt-mcp/commit/bcf3d60622534eba1b7fccd7fdeb99888412acb1))

## [0.5.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.4.4...foundry-mcp-server-v0.5.0) (2025-06-23)


### Features

* add FoundryVTT v13 compatibility and API key configuration UI ([#20](https://github.com/laurigates/foundryvtt-mcp/issues/20)) ([c61559f](https://github.com/laurigates/foundryvtt-mcp/commit/c61559f758a14f4e1bb0d756b88758c10f120760))

## [0.4.4](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.4.3...foundry-mcp-server-v0.4.4) (2025-06-23)


### Bug Fixes

* update README to document comprehensive diagnostics functionality ([#18](https://github.com/laurigates/foundryvtt-mcp/issues/18)) ([66a48ec](https://github.com/laurigates/foundryvtt-mcp/commit/66a48ecfcfce00f8a80698b47fa45c8f36f6b27f))

## [0.4.3](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.4.2...foundry-mcp-server-v0.4.3) (2025-06-23)


### Miscellaneous

* release main ([#14](https://github.com/laurigates/foundryvtt-mcp/issues/14)) ([4feba6d](https://github.com/laurigates/foundryvtt-mcp/commit/4feba6da1c3bba91c7ef6ea0b3d52a5a043e78bc))

## [0.4.2](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.4.1...foundry-mcp-server-v0.4.2) (2025-06-23)


### Bug Fixes

* **author:** update author email ([#12](https://github.com/laurigates/foundryvtt-mcp/issues/12)) ([06e3895](https://github.com/laurigates/foundryvtt-mcp/commit/06e38952cce20a6517725f4a6dc7bbdf9c044661))

## [0.4.1](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.4.0...foundry-mcp-server-v0.4.1) (2025-06-23)


### Bug Fixes

* Update module metadata and URLs ([#9](https://github.com/laurigates/foundryvtt-mcp/issues/9)) ([06aeed4](https://github.com/laurigates/foundryvtt-mcp/commit/06aeed46e584ba4c68762934110ea22a6566c5fb))

## [0.4.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.3.0...foundry-mcp-server-v0.4.0) (2025-06-21)


### Features

* Add Foundry Local REST API module ([7f8383a](https://github.com/laurigates/foundryvtt-mcp/commit/7f8383a9b54b3c374d960aad7f97b0b5ecff7d6d))
* **foundry-local-rest-api:** add local REST API module for FoundryVTT ([ad8b506](https://github.com/laurigates/foundryvtt-mcp/commit/ad8b5060ca231ffefa389cad1e6c8f68f4a4e069))


### Bug Fixes

* update release-please workflow permissions and configuration ([#4](https://github.com/laurigates/foundryvtt-mcp/issues/4)) ([e7528db](https://github.com/laurigates/foundryvtt-mcp/commit/e7528db011e4de1d02020769abf65fb711f8ac12))
* update release-please workflow permissions and configuration ([#5](https://github.com/laurigates/foundryvtt-mcp/issues/5)) ([7e2ea4f](https://github.com/laurigates/foundryvtt-mcp/commit/7e2ea4f9d8bf6a6d3a1dce866e3f487110b00a53))


### Miscellaneous

* release main ([cbac663](https://github.com/laurigates/foundryvtt-mcp/commit/cbac663ae79aeeb9bd98ada23823ea04cf41ebb6))
* release main ([0a6b436](https://github.com/laurigates/foundryvtt-mcp/commit/0a6b436ddd4af83c4dd0c3cb2802f1bb4d8a0047))
* release main ([#2](https://github.com/laurigates/foundryvtt-mcp/issues/2)) ([4b9110d](https://github.com/laurigates/foundryvtt-mcp/commit/4b9110df6c978942affa1f20f68f7a9fdd548e32))

## [0.3.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.2.0...foundry-mcp-server-v0.3.0) (2025-06-16)


### Features

* Add Foundry Local REST API module ([7f8383a](https://github.com/laurigates/foundryvtt-mcp/commit/7f8383a9b54b3c374d960aad7f97b0b5ecff7d6d))
* **foundry-local-rest-api:** add local REST API module for FoundryVTT ([ad8b506](https://github.com/laurigates/foundryvtt-mcp/commit/ad8b5060ca231ffefa389cad1e6c8f68f4a4e069))


### Miscellaneous

* release main ([cbac663](https://github.com/laurigates/foundryvtt-mcp/commit/cbac663ae79aeeb9bd98ada23823ea04cf41ebb6))
* release main ([0a6b436](https://github.com/laurigates/foundryvtt-mcp/commit/0a6b436ddd4af83c4dd0c3cb2802f1bb4d8a0047))

## [0.2.0](https://github.com/laurigates/foundryvtt-mcp/compare/foundry-mcp-server-v0.1.0...foundry-mcp-server-v0.2.0) (2025-06-16)


### Features

* Add Foundry Local REST API module ([7f8383a](https://github.com/laurigates/foundryvtt-mcp/commit/7f8383a9b54b3c374d960aad7f97b0b5ecff7d6d))
* **foundry-local-rest-api:** add local REST API module for FoundryVTT ([ad8b506](https://github.com/laurigates/foundryvtt-mcp/commit/ad8b5060ca231ffefa389cad1e6c8f68f4a4e069))
