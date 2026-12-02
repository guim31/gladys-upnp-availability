# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-02

### Added

- Presence of the UPnP devices of the network (TV, console, NAS, box, amplifier,
  printer), from the answers to an SSDP search run by Gladys at a chosen
  interval: one device per UPnP root device, with "Switched on", "IP address"
  and "Last answer".
- Devices found in the Discover tab, named from their UPnP description, and
  followed by their UPnP identifier when their IP address changes.
- Automatic offline delay from the lifetime each device announces, bounded
  between 3 searches and 10 minutes, or a fixed delay.
- Scene triggers "A UPnP device is switched on" / "switched off", the scene
  action "Check a UPnP device now" and the "UPnP devices" dashboard widget.
- Documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-upnp-availability/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-upnp-availability/releases/tag/v1.0.0
