# Changelog

## [0.6.0](https://github.com/Cadenway/cadenway-api-gateway/compare/v0.5.0...v0.6.0) (2026-12-12)


### Features

* **auth:** serve the desktop sign-in handoff routes ([#95](https://github.com/Cadenway/cadenway-api-gateway/issues/95)) ([d12ea8e](https://github.com/Cadenway/cadenway-api-gateway/commit/d12ea8ec1d617f5491a458622e8dee77cff4df6f))

## [0.5.0](https://github.com/Cadenway/cadenway-api-gateway/compare/v0.4.0...v0.5.0) (2026-12-10)


### Features

* **api:** forward the request language of exports and copies ([#92](https://github.com/Cadenway/cadenway-api-gateway/issues/92)) ([7c300d2](https://github.com/Cadenway/cadenway-api-gateway/commit/7c300d2dbd075a53f864c3e67b790a1f101fef4c))
* **auth:** forward the sso re-authentication attempt sequence and relay its refusal ([#93](https://github.com/Cadenway/cadenway-api-gateway/issues/93)) ([3628e4f](https://github.com/Cadenway/cadenway-api-gateway/commit/3628e4fbe835de90f36f4f8b9628ff319e944f21))
* **auth:** relay the sso re-authentication of the session ([#90](https://github.com/Cadenway/cadenway-api-gateway/issues/90)) ([6fd2240](https://github.com/Cadenway/cadenway-api-gateway/commit/6fd2240a15b50729f62934361f95413bb7c0a455))

## [0.4.0](https://github.com/Cadenway/cadenway-api-gateway/compare/v0.3.0...v0.4.0) (2026-12-08)


### Features

* **account:** serve the account security routes of identity-service ([#30](https://github.com/Cadenway/cadenway-api-gateway/issues/30)) ([30cbbbe](https://github.com/Cadenway/cadenway-api-gateway/commit/30cbbbe6958e7f4e76647540d2666ce6d1303011))
* **api:** expose list dependency edges ([#86](https://github.com/Cadenway/cadenway-api-gateway/issues/86)) ([9dc6f15](https://github.com/Cadenway/cadenway-api-gateway/commit/9dc6f154c891ff747ccf1d28d7fb685dae078dcf))
* **api:** expose read-only HTTP QUERY routes ([#54](https://github.com/Cadenway/cadenway-api-gateway/issues/54)) ([85434d2](https://github.com/Cadenway/cadenway-api-gateway/commit/85434d204542722e7d81833689766147dbc8813a))
* **api:** relay the expanded icon catalogs ([#82](https://github.com/Cadenway/cadenway-api-gateway/issues/82)) ([86ce5ca](https://github.com/Cadenway/cadenway-api-gateway/commit/86ce5ca461399ca9d242d2dfc36f5419d6225323))
* **auth:** check the organization precondition on the routes contracts 0.42.0 pins ([#57](https://github.com/Cadenway/cadenway-api-gateway/issues/57)) ([c7b2ca8](https://github.com/Cadenway/cadenway-api-gateway/commit/c7b2ca8ecd69b92a96c661c647a31b23dcc15a9d))
* **auth:** expose GitHub sign-up routes ([#80](https://github.com/Cadenway/cadenway-api-gateway/issues/80)) ([8535dab](https://github.com/Cadenway/cadenway-api-gateway/commit/8535dab6689ab3946805a5124212bbd38b298438))
* **auth:** relay oauth email confirmation ([#83](https://github.com/Cadenway/cadenway-api-gateway/issues/83)) ([8dcef47](https://github.com/Cadenway/cadenway-api-gateway/commit/8dcef47f484a3aa9e82f9db00a66925f1bd75ae4))
* **auth:** serve two-step verification, its sign-in challenge and the authentication policy ([#32](https://github.com/Cadenway/cadenway-api-gateway/issues/32)) ([1f98a3f](https://github.com/Cadenway/cadenway-api-gateway/commit/1f98a3f25e11ac9aa2b66bf5199b7a80d6826da6))
* **automation:** expose rules and visible execution history ([#47](https://github.com/Cadenway/cadenway-api-gateway/issues/47)) ([60e5789](https://github.com/Cadenway/cadenway-api-gateway/commit/60e57899b04f6e94bd216e315ae74d7f92a60153))
* **billing:** expose the subscription and relay quota refusals ([#44](https://github.com/Cadenway/cadenway-api-gateway/issues/44)) ([c81a652](https://github.com/Cadenway/cadenway-api-gateway/commit/c81a6528351dc46c9e1eb3e42d06875b353ee8c1))
* **billing:** serve monthly usage and meter api token calls ([#69](https://github.com/Cadenway/cadenway-api-gateway/issues/69)) ([7b86db7](https://github.com/Cadenway/cadenway-api-gateway/commit/7b86db7fa24bef3fcbfa4f3394f17e658d1cc4c9))
* **billing:** serve plans, seats, plan changes, portal and sales requests ([#68](https://github.com/Cadenway/cadenway-api-gateway/issues/68)) ([10d3ad3](https://github.com/Cadenway/cadenway-api-gateway/commit/10d3ad38bd4ecccc299a88cd1b89b6b3726ed57e))
* **documents:** expose verified document operations ([#42](https://github.com/Cadenway/cadenway-api-gateway/issues/42)) ([1115712](https://github.com/Cadenway/cadenway-api-gateway/commit/111571234018265aae8c3ee5fed4ca7fde6720f2))
* **gateway:** expose authenticated task attachments ([#40](https://github.com/Cadenway/cadenway-api-gateway/issues/40)) ([df74931](https://github.com/Cadenway/cadenway-api-gateway/commit/df749316cb0b9a58b2ec60e8e0c2768400d22743))
* **gateway:** expose goals reports and list intake ([#37](https://github.com/Cadenway/cadenway-api-gateway/issues/37)) ([717d782](https://github.com/Cadenway/cadenway-api-gateway/commit/717d782735e3988b6bcf336f9747058a3e834a1a))
* **gateway:** expose the P3c foundation operations ([#36](https://github.com/Cadenway/cadenway-api-gateway/issues/36)) ([9861c8c](https://github.com/Cadenway/cadenway-api-gateway/commit/9861c8c481ee4bad2677f1fef5a528b3f8eba1ed))
* **gateway:** relay public site forms to notification ([#48](https://github.com/Cadenway/cadenway-api-gateway/issues/48)) ([4156faf](https://github.com/Cadenway/cadenway-api-gateway/commit/4156fafb7e36bd47ee1abe419cd1251982cd6ed5))
* **gateway:** route intake attachments and private profile media ([#41](https://github.com/Cadenway/cadenway-api-gateway/issues/41)) ([edbf9c4](https://github.com/Cadenway/cadenway-api-gateway/commit/edbf9c4511c6fb47419b688d3ec9ddf606793d47))
* **imports:** serve the onboarding import routes ([#75](https://github.com/Cadenway/cadenway-api-gateway/issues/75)) ([bbc7bae](https://github.com/Cadenway/cadenway-api-gateway/commit/bbc7bae2c9c375abfe9d31f6d753acf71bb8156e))
* **invitations:** relay 429 invitation.keyed-batch-limit-reached on invitation batches ([#60](https://github.com/Cadenway/cadenway-api-gateway/issues/60)) ([f5c25be](https://github.com/Cadenway/cadenway-api-gateway/commit/f5c25be3b4797fd0d1e0b97515d4f07a2ccd392a))
* **invitations:** replay keyed invitation batches and read one invitation ([#59](https://github.com/Cadenway/cadenway-api-gateway/issues/59)) ([0415887](https://github.com/Cadenway/cadenway-api-gateway/commit/0415887c9b2af788ceeada69fcb3676a956f7a01))
* **language:** forward the content language to identity-service and task-service ([#78](https://github.com/Cadenway/cadenway-api-gateway/issues/78)) ([96df291](https://github.com/Cadenway/cadenway-api-gateway/commit/96df291f26915d63b9ef9c8f47092be706a9f4d7))
* **members:** carry the status messages of the members on the member reads ([#63](https://github.com/Cadenway/cadenway-api-gateway/issues/63)) ([6d678af](https://github.com/Cadenway/cadenway-api-gateway/commit/6d678afe832af4f3f0828bfa1f20e4a037685a29))
* **members:** mark member activity requests and pass lastActiveAt on ([#74](https://github.com/Cadenway/cadenway-api-gateway/issues/74)) ([baf12b0](https://github.com/Cadenway/cadenway-api-gateway/commit/baf12b08d780babf1648559b0ec5f89399e84807))
* **me:** serve the status message routes of /v1/me/status-message ([#61](https://github.com/Cadenway/cadenway-api-gateway/issues/61)) ([08b8128](https://github.com/Cadenway/cadenway-api-gateway/commit/08b8128c0bad0965f4bd0db8429297208e831a33))
* **notification:** expose inbox, preferences and reminders ([#39](https://github.com/Cadenway/cadenway-api-gateway/issues/39)) ([2430234](https://github.com/Cadenway/cadenway-api-gateway/commit/2430234d4640dd5306df5296494cbd6c42ead019))
* **organization-deletion:** serve the deletion of an organization ([#72](https://github.com/Cadenway/cadenway-api-gateway/issues/72)) ([db32fce](https://github.com/Cadenway/cadenway-api-gateway/commit/db32fce0c629d26c12ab0040f18398037077166d))
* **organizations:** relay reserved organization addresses ([#56](https://github.com/Cadenway/cadenway-api-gateway/issues/56)) ([0218537](https://github.com/Cadenway/cadenway-api-gateway/commit/0218537c0eeedc4944293ef912cc9ae74b35c747))
* **organizations:** route keyed organization creations to the replaying route ([#89](https://github.com/Cadenway/cadenway-api-gateway/issues/89)) ([3db6810](https://github.com/Cadenway/cadenway-api-gateway/commit/3db681077a4b4c50ecd8f0cb34a46ab9bfed023d))
* **organizations:** serve the audit log, the invitation link and the transfer of ownership ([#66](https://github.com/Cadenway/cadenway-api-gateway/issues/66)) ([8cb5408](https://github.com/Cadenway/cadenway-api-gateway/commit/8cb5408d47e91605b4ba1e7850791095820bb219))
* **rate-limit:** limit anonymous requests and failed bearer tokens per client address ([#28](https://github.com/Cadenway/cadenway-api-gateway/issues/28)) ([8b91a8a](https://github.com/Cadenway/cadenway-api-gateway/commit/8b91a8a352426d04746e4f7b0f9467120e67bfcf))
* **rate-limit:** refuse api token calls over the monthly allowance ([#70](https://github.com/Cadenway/cadenway-api-gateway/issues/70)) ([bbcd205](https://github.com/Cadenway/cadenway-api-gateway/commit/bbcd2052a7bd580248a96de9d9493171f4e104cb))
* **realtime:** expose single-use socket tickets ([#38](https://github.com/Cadenway/cadenway-api-gateway/issues/38)) ([4c6e55f](https://github.com/Cadenway/cadenway-api-gateway/commit/4c6e55fac75315b7d9466ae9b442ecb88135b9c2))
* remove checklist items, list the largest files, pass account preferences ([#65](https://github.com/Cadenway/cadenway-api-gateway/issues/65)) ([d93af97](https://github.com/Cadenway/cadenway-api-gateway/commit/d93af97d91a616ed4e06839246da06c29c5bf67b))
* **routes:** serve organizations, members, invitations and api tokens behind scopes ([#26](https://github.com/Cadenway/cadenway-api-gateway/issues/26)) ([08a1257](https://github.com/Cadenway/cadenway-api-gateway/commit/08a12572707187477286c72d6196f164ee3d2052))
* **search:** expose the authorized command palette ([#43](https://github.com/Cadenway/cadenway-api-gateway/issues/43)) ([adda068](https://github.com/Cadenway/cadenway-api-gateway/commit/adda06825f419122d5537c728d714bd8d18602fc))
* **sign-in-providers:** serve the sign-in provider routes and route receipts by intent ([#76](https://github.com/Cadenway/cadenway-api-gateway/issues/76)) ([cd8e3f8](https://github.com/Cadenway/cadenway-api-gateway/commit/cd8e3f8e42829d51a034f329ade7d8076da2726b))
* **tasks:** expose the task collaboration operations ([#35](https://github.com/Cadenway/cadenway-api-gateway/issues/35)) ([e584044](https://github.com/Cadenway/cadenway-api-gateway/commit/e5840448c6a45f4ace35b4d508ff9197d7875c65))
* **tasks:** serve task git links and the development part of the task detail ([#58](https://github.com/Cadenway/cadenway-api-gateway/issues/58)) ([d0bf326](https://github.com/Cadenway/cadenway-api-gateway/commit/d0bf3262223a326502b35e992834a76fecb67567))
* **tasks:** serve the access, archive, trash and deletion routes of task-service ([#34](https://github.com/Cadenway/cadenway-api-gateway/issues/34)) ([5e6f46c](https://github.com/Cadenway/cadenway-api-gateway/commit/5e6f46c1de3c3e5d9632630f08d1c6dff8f10ed4))
* **tasks:** serve the task core routes of task-service ([#33](https://github.com/Cadenway/cadenway-api-gateway/issues/33)) ([6b6e113](https://github.com/Cadenway/cadenway-api-gateway/commit/6b6e11346d17da0aa6c26a57c1946211279cb912))
* **webhooks:** relay signed Git deliveries ([#46](https://github.com/Cadenway/cadenway-api-gateway/issues/46)) ([967b458](https://github.com/Cadenway/cadenway-api-gateway/commit/967b4588f02b31ff76e5017fc963b75ac2dcd19e))


### Bug Fixes

* **api-tokens:** answer a lost organization on token creation as not selected ([#73](https://github.com/Cadenway/cadenway-api-gateway/issues/73)) ([20a767d](https://github.com/Cadenway/cadenway-api-gateway/commit/20a767d8ac5cf09283a169cd2f4905932b7250f2))
* **api:** relay the organization logo reference ([#84](https://github.com/Cadenway/cadenway-api-gateway/issues/84)) ([fe646e1](https://github.com/Cadenway/cadenway-api-gateway/commit/fe646e17167cd7cdce6aead04785cebaa32491e2))
* **deploy:** pass through the OTLP endpoint ([#81](https://github.com/Cadenway/cadenway-api-gateway/issues/81)) ([8d9f110](https://github.com/Cadenway/cadenway-api-gateway/commit/8d9f110e0374e3378b5b697a020682bcff921bee))
* **gateway:** batch Task visibility for automation history ([#53](https://github.com/Cadenway/cadenway-api-gateway/issues/53)) ([5a23b31](https://github.com/Cadenway/cadenway-api-gateway/commit/5a23b3116267dabbf5177c747a5515968eeb398a))
* **gateway:** bound request admission and task exports ([#50](https://github.com/Cadenway/cadenway-api-gateway/issues/50)) ([a724530](https://github.com/Cadenway/cadenway-api-gateway/commit/a724530cdc74e4a6d971b147af69ced8ea735df9))
* **gateway:** harden organization context and request admission ([#49](https://github.com/Cadenway/cadenway-api-gateway/issues/49)) ([b014988](https://github.com/Cadenway/cadenway-api-gateway/commit/b0149885fdb2390c75d7816236cf1fc4f4e503e3))
* **gateway:** pin board reads to the requested organization ([#52](https://github.com/Cadenway/cadenway-api-gateway/issues/52)) ([7260b3d](https://github.com/Cadenway/cadenway-api-gateway/commit/7260b3d8b1c49e5fb732169f6a0ec5d8f7816c7b))
* **http:** never answer a public read with 304 ([#62](https://github.com/Cadenway/cadenway-api-gateway/issues/62)) ([6940a7f](https://github.com/Cadenway/cadenway-api-gateway/commit/6940a7f7f8bd2081bf416ec0a4d8f12b8c899abe))
* **invitations:** relay the invitation email limits with retry-after ([#29](https://github.com/Cadenway/cadenway-api-gateway/issues/29)) ([89944f4](https://github.com/Cadenway/cadenway-api-gateway/commit/89944f4ecd1964487e3931c1faaad14736a7fc46))
* **organizations:** sign the recent authentication check without an organization ([#67](https://github.com/Cadenway/cadenway-api-gateway/issues/67)) ([1ad4cd9](https://github.com/Cadenway/cadenway-api-gateway/commit/1ad4cd969f86a982a7cee8e7958a9dbb3e1658bc))
* **reporting:** relay weekly timesheet estimates ([#85](https://github.com/Cadenway/cadenway-api-gateway/issues/85)) ([5d4aa6e](https://github.com/Cadenway/cadenway-api-gateway/commit/5d4aa6e22fa7b6eebc12421c3c7262aad9caaf59))
* **tasks:** cancel task detail calls when no longer needed ([#45](https://github.com/Cadenway/cadenway-api-gateway/issues/45)) ([c83ee70](https://github.com/Cadenway/cadenway-api-gateway/commit/c83ee700b12a29dbe00ac95ef19f37ca396c9524))
* **time:** relay recorded subtask minutes ([#87](https://github.com/Cadenway/cadenway-api-gateway/issues/87)) ([80485ed](https://github.com/Cadenway/cadenway-api-gateway/commit/80485ed44a16c67e8efccb028763ba1f2cfea1f4))

## [0.3.0](https://github.com/Cadenway/cadenway-api-gateway/compare/v0.2.0...v0.3.0) (2026-11-16)


### Features

* **auth:** serve the authentication routes through identity-service ([#20](https://github.com/Cadenway/cadenway-api-gateway/issues/20)) ([81e38ae](https://github.com/Cadenway/cadenway-api-gateway/commit/81e38ae3265a164f37d197d4ccdb2a23dbcc0eff))
* wire the gateway onto nest-common 0.3.0 ([#18](https://github.com/Cadenway/cadenway-api-gateway/issues/18)) ([f8f2e14](https://github.com/Cadenway/cadenway-api-gateway/commit/f8f2e14d2c53a0ce97c1c1d39c1138b7666dab82))


### Bug Fixes

* **auth:** forward the sign-up password to its verification ([#21](https://github.com/Cadenway/cadenway-api-gateway/issues/21)) ([a7b14bf](https://github.com/Cadenway/cadenway-api-gateway/commit/a7b14bfd3128d5dfbff4105588338b397a99656c))
* **deps:** answer a malformed json body without echoing it ([#22](https://github.com/Cadenway/cadenway-api-gateway/issues/22)) ([06cfa4b](https://github.com/Cadenway/cadenway-api-gateway/commit/06cfa4b90eef1bd2faf08fd2a0f8b1cf217d4f53))

## [0.2.0](https://github.com/Cadenway/cadenway-api-gateway/compare/v0.1.0...v0.2.0) (2026-11-15)


### Features

* wire the gateway onto the service kit ([#16](https://github.com/Cadenway/cadenway-api-gateway/issues/16)) ([c1587de](https://github.com/Cadenway/cadenway-api-gateway/commit/c1587de6f8b3b85a1b9a5870b0fdeac31e6cf464))

## 0.1.0 (2026-11-12)


### Bug Fixes

* **deploy:** sign the deploy commits with the bot's noreply address ([#3](https://github.com/Cadenway/cadenway-api-gateway/issues/3)) ([91a5968](https://github.com/Cadenway/cadenway-api-gateway/commit/91a59682b789f6cdac7a4a707bc88b4ab23b27db))
