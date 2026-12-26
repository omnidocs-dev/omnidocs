# Trace a requirement into a release

## Collect evidence

Open **My workspace & engineering → Requirements**. Describe the acceptance criterion “An order below 100 stays on Checkout.” Connect the issue, BPMN task, C4 component, API operation and implementation. Record the actual test result. Inspect the matrix for missing evidence. A failed test needs attention even when all links exist.

## Compare two releases

1. Open **Releases**. Freeze the available sources under the name Checkout and a unique version.
2. Update the linked runbook, publish it and create a second release with a different version.
3. Compare the two bundles. Check the line-level differences and download release-notes.txt. Verify the first snapshot still shows the original description.

## Confirm the running revision

Open **Infrastructure** and check the environment, deployed revision, health and dashboard links. Compare the reported revision to the intended one. A saved release records evidence. Deployment still happens through your delivery system.
