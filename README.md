# UPnP Presence for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com) that tells which UPnP
devices of the local network are on — TVs, game consoles, NAS, boxes, amplifiers, speakers,
printers — from their answers to an SSDP search. No IP address to type, no cloud, no account, and
nothing sent to the devices but the search itself.

> **Feedback welcome.** The integration is covered by automated tests built on real SSDP
> announcements and UPnP descriptions (a Denon amplifier and a Samsung printer), but has not yet run
> in a real Gladys installation, nor against every brand of TV or console. Please report what works
> and what does not in the [issues](https://github.com/guim31/gladys-upnp-availability/issues).

## Features

- **One device per UPnP device you follow**: **Switched on** (presence sensor, with history, a
  yes/no condition in scenes), **IP address** and **Last answer** (local date and time).
- **No configuration per device**: the Discover tab lists every UPnP root device that answered, named
  from its UPnP description; a device is followed by its UPnP identifier, even when its IP address
  changes.
- **No flicker**: a device is shown off once it has not answered for the lifetime it announces
  (`CACHE-CONTROL max-age`), bounded between 3 searches and 10 minutes, or for a fixed delay.
- **Scene triggers** _A UPnP device is switched on_ / _switched off_ (with the name, the address and
  the minutes spent in the previous state); **scene action** _Check a UPnP device now_ (a fresh
  search, then on/off as a number for "Continue only if").
- **Dashboard widget** _UPnP devices_: which devices are on, with their address, and when the others
  last answered.
- English, French, German and Spanish.

## Requirements

- Gladys Assistant **5.2.0** or later (mediated SSDP search by the core; widgets and scenes).
- Devices on the same network (subnet, VLAN) as the Gladys machine.
- A firewall on the Gladys machine that lets the SSDP answers in (UDP from the LAN): a default `ufw`
  setup drops them, see the troubleshooting section of the documentation.

## Installation

1. In Gladys, open **Integrations → Install from GitHub** and enter
   `https://github.com/guim31/gladys-upnp-availability` (or install it from the catalog once it is
   listed). The install screen shows the one access the integration asks for: **SSDP search for
   upnp:rootdevice**.
2. Switch on the devices to follow, open the **Discover** tab and press **Add to Gladys**.
3. Optionally, set the search interval and the offline delay in **Configuration**.

The user guide is in [`docs/en.md`](docs/en.md) ([français](docs/fr.md), [Deutsch](docs/de.md),
[español](docs/es.md)); Gladys links it from the Configuration screen.

## How it works

```
Gladys core (host network)                 Integration (bridge network, sandbox)
  M-SEARCH upnp:rootdevice  <── scanNetwork('ssdp') every 30 s to 5 min
  raw answers               ──> one sighting per root device (USN uuid)
                                 GET LOCATION (same IP only) → name, model
                                 last answer + offline delay → on / off
                                 publishChangedStates, scene events, widget
```

- The container sits on a Docker bridge: it can neither send nor hear SSDP multicast. The core sends
  the M-SEARCH from the host network and relays the raw answers (`network_discovery` of the
  manifest). The `ssdp:alive` / `ssdp:byebye` announcements never reach the container, so switching
  off is seen when the searches stay unanswered, not instantly.
- The description is read once per device and address, only at the address that answered, without
  redirect, 4 s and 256 KB at most. Nothing else is ever sent to a device.
- What was learnt is kept in `/data/devices.json`, so a restart neither forgets the names nor switches
  every device off: a device that does not answer after a restart is shown off only after a whole
  delay.

## Limits

- Presence means "answers UPnP searches": many TVs and boxes keep answering in standby, and a device
  with UPnP/DLNA disabled never answers.
- IPv4 only, one network (SSDP does not cross routers).
- Not for the UPnP IGD statistics of an internet box (traffic, external IP, port mappings): see
  [`callemand/gladys-upnp-igd`](https://github.com/callemand/gladys-upnp-igd). The media control of
  DLNA renderers is [`guim31/gladys-dlna`](https://github.com/guim31/gladys-dlna).

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests run against the SDK's fake Gladys (`@gladysassistant/integration-sdk/testing`) and never
touch the network; the fixtures under [`test/fixtures`](test/fixtures/README.md) are real,
anonymized SSDP announcements and UPnP descriptions.

## Credits

- The idea follows the "UPnP availability" sensors of the Home Assistant community: a device is on
  while it answers SSDP. No code was taken from them.
- The dependency-free XML reader comes from [`guim31/gladys-dlna`](https://github.com/guim31/gladys-dlna)
  (Apache-2.0).
- UPnP™ is a trademark of the Open Connectivity Foundation. The cover shows the UPnP Forum logo, public domain
  ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Logo_of_the_UPnP_Forum.svg)).

Not affiliated with the Open Connectivity Foundation, the UPnP Forum, Gladys Assistant's authors or
any device brand.

## License

[Apache-2.0](LICENSE)
