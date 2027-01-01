# Licensing and commercial readiness

## Dual licensing

The owner selected GNU Affero General Public License version 3 only (SPDX: AGPL-3.0-only) for first-party software, with an alternative commercial license to be negotiated separately. See the unmodified AGPL text in [LICENSE](../LICENSE). The repository remains private until the owner authorizes publication.

AGPL permits commercial use, modification, redistribution and paid hosting, subject to its terms. It does not prohibit competitors. Section 13 requires operators of modified versions that support remote network interaction to offer their remote users the Corresponding Source of that version. Distribution of frontend builds also requires compliance with the applicable conveyance provisions. Before deploying under AGPL, provide a prominent, accessible source offer for the exact deployed version, including the applicable build/install scripts and license notices, and verify that users entitled to source can actually obtain it. A link to an inaccessible private repository is insufficient. Alternatively, ensure the deployment is authorized under the rights holder's separate licensing rights, with third-party obligations still satisfied.

The rights holder may offer a separate written commercial agreement (e.g. proprietary integration or redistribution). No such agreement or automatic exception is granted by this repository. Terms, pricing, contracting entity and contact details are not yet established. The legal identity of the copyright holder and chain of title must be confirmed before commercial licensing or public release. The project's organization name is not assumed to be a legal entity. Existing recipients retain their AGPL rights under its terms.

## Contributions and third-party components

Preserve copyright and notices. Maintain a dependency and asset inventory. Check both AGPL compatibility and the rights needed for alternative commercial distribution; a dependency's open-source license does not automatically permit relicensing it under proprietary terms. Do not copy code from SCORCH or Sirad Morse without reviewing their terms. Use suitable permissively licensed dependencies where practical.

External code contributions are not accepted or merged until an approved contributor license agreement (CLA) or another written rights arrangement covers the necessary use, modification, distribution and commercial sublicensing rights. A DCO or ordinary AGPL contribution alone does not grant all those rights. Do not invent a CLA or represent one as executed. See CONTRIBUTING.md.

The Rust code in `native/` links one third-party crate into the WebAssembly of the app: `libm` 0.2.16 (MIT, [license and notices](../native/libm-LICENSE.txt), linked from the Licenses page), beside the standard library of Rust (MIT or Apache-2.0). Both allow AGPL and commercial distribution with their notices.

The native app in `desktop/` links the crates of its `Cargo.lock`, and carries the original files of IBM Plex Sans and Space Grotesk under the [SIL Open Font License](../desktop/studio/fonts/). It is not published. A published build needs the notices of all of them.

## Music and assets

The project intends that users may use, modify, release and monetize their generated MIDI and audio without AeonTune-imposed royalties or a requirement to license their music under AGPL merely because they used the software. AGPL section 0 governs output: a work is covered only if its content constitutes a covered work. This is not a guarantee of copyright ownership, originality or clearance. Third-party material, model/provider terms and asset-specific licenses may apply.

The owner authorized public distribution of the [selected 808 and 909 recordings](../client/samples/README.md) with AeonTune. The native app contains them too. These recordings, other samples, presets, voices and branding are not automatically licensed under AGPL. Clearly identify separately licensed files and their applicable terms before redistribution; keep unapproved assets private. Verify sample redistribution rights separately from music-production rights. Do not publish third-party marks or voice clones without authorization.

## Commercial and publication readiness

AeonTune is a working brand pending EU/US clearance, including potentially similar AEON music-software marks. Review provider and model licenses, weight licenses, output terms, voice consent, privacy, retention, quotas and billing. Move the frontend from GitHub Pages to a commercial-compatible host before offering SaaS. Obtain qualified legal review of the CLA, rights ownership, alternative commercial agreement and asset licenses before launch.

References: https://www.gnu.org/licenses/agpl-3.0.html and https://spdx.org/licenses/AGPL-3.0-only.html .
