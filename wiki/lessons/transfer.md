# Move a workspace safely

## Choose the right export

| Goal | Format | Important limit |
| --- | --- | --- |
| Create an independent copy | Export workspace | Published Markdown and relative paths |
| Consume a diagram model | Model JSON | Cannot replace a service backup |
| Show a local example offline | Portable HTML | No hosted sessions |
| Recover service data | Database and storage backup with matching keys | Validate on a separate installation |

## Import a practice copy

As the space creator, select **Export workspace**. As the destination project owner, choose **Import workspace → Choose export**. Select the downloaded .omnidocs.json file. For Markdown sources choose **Choose folder** instead.

Read validation notes, confirm the destination name and description, then complete the import. Check the owner's quota, 2,000-file limit and 10 MiB size limit if the import cannot proceed.

## Verify before sharing

Compare views and layouts. Open History to check the first version. Recreate intended access explicitly. Earlier versions, invitations, pending drafts and service Pages are outside the Markdown transfer. Use [backup and recovery](#security) for a full restore.
