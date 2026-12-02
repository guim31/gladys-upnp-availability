# Test fixtures

- `upnp/denon-avr-description.xml` and `upnp/samsung-printer-description.xml`: real UPnP
  device descriptions read on a home network (a Denon AVR-S650H amplifier, HEOS
  firmware, and a Samsung C460 printer), anonymized: IP addresses moved to
  192.0.2.0/24, MAC addresses, UUIDs and serial numbers replaced.
- `ssdp-notify-real.json`: the `ssdp:alive` announcements the same devices sent during
  40 seconds, captured on the network and anonymized the same way.
- `ssdp-results.json`: the shape the Gladys core returns for a mediated SSDP scan
  (`[{ source_ip, source_mac?, source_port, headers }]`). The first two answers carry
  the headers of the real announcements above (the M-SEARCH answers themselves were
  dropped by the firewall of the capture machine); the box, the IPv6 and the garbage
  answers are synthetic edge cases.
- `gladys-feature-table.json`: the category/type couples the Gladys front displays.
