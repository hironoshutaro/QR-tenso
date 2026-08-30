# Changelog

## 1.0.0 - 2026-08-30

- Released QR Relay as an independent public application.
- Removed dependencies on the private amane-tools monorepo and its branding.
- Added standalone theme controls, documentation, CI, and GitHub Pages deployment.

## 0.4.0 - 2026-08-10

- Rebuilt the complete tool interface around the shared Portal layout, cards,
  buttons, theme controls, and design tokens.
- Reorganized all four transfer modes for clearer responsive operation without
  changing the QR transfer protocol.
- Reused the Portal navigation and sidebar toggle so controls remain in the
  same positions while moving between the Portal and QR Transfer.
- Replaced the separate content and direction selectors with one compact,
  accessible transfer mode selector.

## 0.3.1 - 2026-08-10

- Integrated the existing QR text and file transfer features into the amane-tools monorepo.
- Applied the shared theme infrastructure and Portal design language.
- Fixed local Portal proxy access by using a consistent IPv4 development host.
