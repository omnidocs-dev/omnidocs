# Create a team space

Use a verified service account. If you already have an invitation, accept it instead of creating a second organization.

## Build the hierarchy

![The service dashboard shows plan usage above Explorer and New organization](dashboard.png)

1. Choose **New organization** and enter Orbit Commerce. Check the organization count above Explorer.
2. Open that organization and create a project called Storefront. A project groups related spaces.
3. Open Storefront and create a space called Checkout lab. Open the space. The initial model has a system and a containers view.

![The owner's initial Studio view with History, Access and Export workspace](owner.png)

## Test access

Open **Access** as owner. Invite a teammate as an editor at the project level. After they accept, ask them to open Checkout lab. They should see **Edit workspace**. Repeat with a viewer account and check the read-only label.

A more restrictive space grant cannot override an inherited editor grant. Remove the original grant at the level where you issued it. Check independent grants before promising that access has ended.

## If creation stops

Check the owner's plan and archived resources. Invitations to someone else's resources do not use your own creation allowance. See [service limits and plans](#service).
