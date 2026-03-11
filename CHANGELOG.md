# Changelog

All notable changes to this project are documented in this file.

The format is based on Keep a Changelog and this project follows Semantic Versioning.

## [0.1.0] - 2026-03-10

### Added

- Initial public release of ClawHive.
- Multi-user Router for OpenClaw with per-channel identity, access control, audit logging, and admin tooling.
- Webhook ingress for Slack, Telegram, and WhatsApp (Twilio), with signature verification and deduplication.
- Invite-based onboarding, tenant approval flow, cross-channel link codes, and per-user agent routing.
- Monthly cost quota enforcement, usage tracking, and quota management APIs/UI.
- Local Docker development stack and AWS Terraform reference deployment.
- Project documentation, contribution guide, code of conduct, security policy, and maintainer metadata.

### Security

- Webhook verification for supported channels.
- Inbound prompt-injection detection with block-by-default policy.
- Structured audit logging for security-relevant actions.

### Notes

- v0.1 uses a trusted-operator, shared-process model.
- Strong multi-tenant isolation is not part of this release.
- WhatsApp support is implemented but not yet validated against live traffic.
