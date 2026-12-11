# Test profile: SSP (Bitbucket, KVM host)

STATUS: NOT CONFIGURED. This profile is a placeholder until the user provides Bitbucket access and the KVM test host details.

Until it is filled in, the tester must return verdict `BLOCKED` for every SSP repo with the reason "SSP test profile not configured". `ergon start pr` then refuses to open a PR, so nothing untested can reach Bitbucket.

## To fill in (ask the user)

- KVM host: address, SSH user, how credentials are provided (key path or agent; never store secrets in this repo; use env var names or `~/.ergon/secrets/`).
- How to build and deploy the change onto the host (artifact format, copy method, install command).
- Which VMs or guests to use, how to reset them to a clean snapshot, and how to run the suites on them.
- Pass/fail criteria, log locations, timeouts, and how to release the host when done (use `ergon lock acquire ssp-kvm`).
- Bitbucket: workspace, repo slugs, default branch, PR API (REST or `bkt`), token env var name, and the clone URL template for `config/profiles.json`.
- Jira project key for SSP (the profile assumes `SSP`).
