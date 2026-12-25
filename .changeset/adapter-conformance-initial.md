---
'@cred-kit/adapter-conformance': minor
---

Initial release of the reusable storage-adapter conformance suite.

- Export `assertAdapterConformance`, `assertUserAdapterConformance`,
  `assertRefreshTokenAdapterConformance`, individual check factories, `AdapterConformanceError`,
  and the conformance option/target types.
- Check declared capabilities, CRUD behavior, query operators, atomic compare-and-set and login
  counters, duplicate-key translation, and safe refresh-token deletion.
