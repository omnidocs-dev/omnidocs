# Build and operate the handbook

## Read locally

Run `npm ci` once and `npm run build` from the repository root. Start the regular application and visit `/wiki/index.html`. F1 and the books button in Studio open a side panel. A public static host only needs the contents of `dist/wiki`. Opening its index.html directly works offline. Serve a disconnected installation without analytics or third-party assets. The built-in web service supplies the optional account functions.

The public reader, full book, screenshots and practice app belong together. Keep the structure intact. The portable single-file architecture export remains separate. It does not contain this directory.

## Author and review

- Add English guides in `wiki/lessons`. Register the ID, title, source stem, picture, chapter and level in `wiki/catalog.json`. IDs beginning with team- are reserved. Keep internal notes outside the public catalog.
- Put sanitized screenshots in `wiki/images`. Existing approved assets also come from `docs/images`. Use a filename, including extension, as the Markdown image target. Use lowercase letters, digits and hyphens. Provide descriptive alt text. Concept figures are generated in scripts/wiki/concepts.mjs.
- Link articles with a hash and catalog ID. Check both the website and the context panel. Existing reference articles are sourced directly from docs. The build normalizes local links and adds missing lead images. The Structurizr article excludes the old installation's inspection sample.
- Official contributors must sign in as verified members listed by exact email in the backend environment variable `OMNIDOCS_WIKI_EDITORS` (comma-separated). Configure at least two people for independent review. This privileged role can read official feedback. Leave the variable unset on customer installations that only consume the official edition.
- In Official, choose **Edit this guide**. Edit blocks or Markdown and inspect the preview. Submit a draft. A different authorized reviewer opens Review and approves the version. Download the approved Markdown. Apply the reviewed changes to the corresponding Git source and open a normal review. Compare the diff, preserving source-specific links and any deliberately omitted internal material. Only a built release changes the public edition. The application cannot push to Git. Revert in Git or load an earlier copy and submit it for review.
- In an organization, members with editor rights submit drafts. An owner publishes another author's work. A different organization editor may publish a draft submitted by the owner. A viewer reads only the latest publication. A space-only grant cannot access the organization handbook. Each source switch clears the search and results. Organization drafts, published versions and feedback live in the service database. They are never packaged into the public build. Use a database backup to preserve them. Exporting a space does not include them.

## Release and offline update

1. Set the release version in package.json and keep package-lock.json consistent. Optionally set WIKI_DATE to the release date in YYYY-MM-DD format.
2. Run `npm run build`, `npm test` and inspect `output/wiki-audit/coverage.md`. A changed interface file is a prompt for visual review. After reviewing affected screenshots, run `node scripts/wiki/quality.mjs --record-baseline` and commit the updated baseline with the images. A text match alone does not count as a verified walkthrough.
3. Before moving to the next version, run `npm run wiki:archive` once. Include the frozen book and images in Git. Future builds show the older editions in the version menu. Archived editions use the current reader in read-only mode. There is no older edition bundled in the first release.
4. Run `npm run wiki:pack` on a build host with the zip utility. Distribute the ZIP and its checksum from output/handbook through the normal trusted release channel.
5. On a disconnected host, verify the expected checksum with `shasum -a 256 -c OmniDocs-Handbook-0.1.0.zip.sha256` for the first edition. Extract to a new directory, open index.html and check the article images and practice. For a static server switch the document root only after verification. Retain the previous directory for rollback. For the packaged application rebuild the images so frontend and backend serve the same edition. Avoid replacing a running installation's database or source volumes.

## Optional assistant and feedback

The default is off. To opt in, set OMNIDOCS_WIKI_AI to local or cloud on the backend, alongside the existing OMNIDOCS_AI_URL, OMNIDOCS_AI_MODEL, OMNIDOCS_AI_HOSTS and optional OMNIDOCS_AI_TOKEN. When OMNIDOCS_AI_SPACES restricts providers, allow the wiki scope explicitly. Local mode accepts only loopback endpoints. Review the endpoint operator and network policy independently. The provider receives the submitted question and excerpts from up to three server-selected official documents. Do not enter sensitive information. Organization materials are excluded in both modes. Standalone file copies have no AI connection.

Feedback and view events from verified sessions use the installation database. Viewers do not receive other people's reports. Official reviewers and organization owners see the latest 500 events for their scope. No event forwarding is configured by the handbook. Offline events stay in that browser. Browser storage is device-specific. Protect shared devices accordingly. Monitor database growth and include feedback in the operator's data retention review.

## Reproduce the checks

Set PLAYWRIGHT_CORE to an installed playwright-core package path when it is outside the local dependency tree. Chrome must be installed. Run the following in a local development environment.

```sh
node --import tsx scripts/wiki/browser.mjs
node --import tsx scripts/wiki/check.mjs
```

The first harness captures synthetic role views. The second opens the disconnected site and the practice model, checks the service workflow with temporary accounts and writes a full PDF under output/handbook. Browser screenshots stay under output/playwright/wiki. Review them before promoting any image. The test scripts use temporary loopback ports and fixture storage. No production service is needed.

## Maintain the illustrated control reference

Run `node scripts/wiki/inventory.mjs` to refresh the parallel lists in `output/wiki-audit/controls.json` and `sites.json`. Read the source and inspect conditional labels, handlers, permissions and disabled states. Each site has a file, line, column and signature. Repeated instances of the same JSX template share instructions.

Edit `wiki/control-guide.txt` in Git. These generated sections are excluded from the article editor. Start a file with `@Component article-id` and a section with `#Audience / Heading`. Optionally add `!image.png Descriptive alternative` after the heading. Otherwise the article illustration applies. Use one-based ordinals within the file, for example `2-4 Choose a space | Select its name to open the model.` Cover each ordinal once. A group can describe related actions, options or a dialog and its controls.

Compare the ordered signatures of each changed file with `wiki/control-sites.json`. Update the affected entries only after checking the corresponding instructions and any shifted ordinals. The build rejects drift, gaps, overlapping ranges and missing illustrations. Changes outside JSX may still affect behavior. Review the separate visual baseline and test relevant workflows.

Run `npm run wiki:audit`. Open the links in `output/wiki-audit/coverage.md` alongside the built site. The JSON report includes the source coordinates, audience, heading, control, instruction and image. A literal caption diagnostic may show localized symbols, placeholders, split JSX fragments or counts. It does not determine coverage.

With Chrome and PLAYWRIGHT_CORE configured, run `node --import tsx scripts/wiki/capture-controls.mjs` to stage screenshots from the isolated fixture. Inspect them before copying to wiki/images. Rebuild and run `node --import tsx scripts/wiki/check.mjs` to verify every mapped instruction in the rendered table, decode all referenced images, exercise section links and export the PDF.
