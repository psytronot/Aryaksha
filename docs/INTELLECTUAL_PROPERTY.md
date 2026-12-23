# Aryaksha — Intellectual Property and Acceptable Use

**Claimed creator and proprietor:** Sai Akhil Malladi  
**Copyright notice:** Copyright © 2026 Sai Akhil Malladi. All rights reserved.  
**Project:** Aryaksha Space Exploration Lab / Orbital Lab

> Ownership statement: The proprietor asserts ownership of the original software, source code, documentation, original graphics, interface designs, engineering workflows and other original materials created for Aryaksha, subject to verification of authorship, contributor agreements, third-party licences and applicable law. This statement does not claim ownership of third-party libraries, NASA or other public datasets, externally sourced imagery, fonts, maps, models, or other materials owned by others.

## All rights reserved — no public licence

No open-source licence is granted by this repository. Unless the proprietor gives prior written permission or a statutory exception applies, no permission is granted to copy, modify, distribute, sublicense, sell, commercially exploit, publish derivative works from, or otherwise reuse proprietary Aryaksha materials.

To the extent permitted by applicable law, users must not reverse engineer, decompile, disassemble, circumvent technical protection measures, probe for hidden endpoints, extract proprietary server-side logic, or attempt to obtain source code or confidential implementation details except where a non-waivable legal right expressly permits the activity.

This notice is not a substitute for a signed contract, patent filing, trademark registration, or proof of chain of title. Mandatory rights and exceptions under applicable law remain unaffected.

## What is and is not proprietary

The claim applies only to original material for which the proprietor has valid rights. It does not override:
- Open-source component licences and their notices.
- Rights in third-party assets, fonts, textures, imagery, maps, satellite products, scientific datasets, APIs, or models.
- Public-domain materials and government data subject to their own terms.
- Contributor, employee, contractor, university, or other agreements that may allocate rights differently.

A software bill of materials and asset-provenance register must identify third-party material and its applicable terms. Do not remove required attributions.

## Security and anti-extraction controls

A public website cannot be made impossible to reverse engineer. Browser-delivered JavaScript, HTML, CSS, network requests, and rendered assets can be inspected by visitors. Minification and obfuscation raise effort but are not reliable security boundaries.

The engineering release policy is therefore:
1. Keep the source repository private while proprietary implementation is being protected. Public forks and copies already made cannot be recalled by changing visibility.
2. Keep proprietary algorithms, mission-analysis logic, credentials, signing keys, and sensitive datasets on controlled server-side services; never ship secrets or privileged keys in browser bundles.
3. Expose only authenticated, least-privilege APIs; validate requests server-side and apply rate limits, quotas, abuse detection, audit logs, and monitoring.
4. Use access controls, encrypted secrets, dependency and vulnerability scanning, backups, and a documented incident-response process.
5. Review production bundles and network traffic for accidental source maps, secrets, internal endpoints, debug routes, and unnecessary proprietary data.
6. Maintain dated releases, signed tags where feasible, source snapshots, commit history, contributor records, and evidence of authorship.
7. Have a qualified IP/security professional review proposed restrictions and enforcement in each target jurisdiction.

## Ownership and registration workflow

Before filing any application:
- Confirm the proprietor's exact legal name and identity details.
- Identify all human authors and inventors and obtain legally valid assignments or licences where needed.
- Review employment, contractor, university, collaboration and AI-tool terms.
- Inventory third-party dependencies and assets.
- Prepare copyright registration evidence for eligible original software and content.
- Conduct trademark clearance for Aryaksha, Orbital Lab and logos.
- Have a registered patent agent assess specific technical inventions, prior art, novelty, inventive step, industrial applicability and statutory exclusions before public disclosure or filing.

**Status:** This repository notice records the proprietor's assertion and intended rights-reserved policy. It is not a government registration, patent grant, trademark registration, legal opinion, or guarantee that every contributor-created item is owned by the proprietor.