# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

The integration stores in `/data/devices.json` what it learnt of each UPnP
device of the network (UPnP identifier, IP address, description URL, name,
manufacturer, model, time of the last answer). It holds no secret and no
account. On the network, it only asks Gladys to send an SSDP search
(`M-SEARCH upnp:rootdevice`) and reads, over plain HTTP, the description of a
device at the address that answered (never another host, never a redirect,
256 KB at most). It sends no command and no wake-up to any device. SSDP
answers are untrusted input: they are bounded and parsed without any
dependency.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the third-party services and devices the integration talks to.
