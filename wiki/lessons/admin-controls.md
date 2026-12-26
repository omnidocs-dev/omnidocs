# Administrator controls and connections

## Users, resources and activity

| Control | How to use it |
| --- | --- |
| Save settings | Apply the selected registration and account settings. Check the activation method afterward. |
| Back to users | Return to the directory after inspecting an account. |
| Revoke sessions | End active sessions for the affected member. Check the identity first. |
| Manage resources | Inspect the organization, project and space hierarchy. |
| Resource kind and Resource status | Narrow the list. All types and All statuses remove those restrictions. |
| Save details | Apply the reviewed name and description. |
| All activity or User activity | Switch between the full activity list and a member's activity. Compare timestamps in UTC. |
| Previous page and Next page | Move through the matching records. |

## Mail and authentication

Select the SMTP server, for example smtp.example.com, and the matching transport. **STARTTLS (usually 587)** requires the corresponding server policy. **Optional for a trusted relay** applies only to a relay configured to accept that delivery method. Set an approved sender address such as notifications@example.com. Use a test recipient and check **Refresh status** in mail history before relying on verification messages.

During authenticator enrollment, **Start again** restarts setup. Treat the displayed key as a secret. Do not copy real values into feedback, screenshots or a public article.

## Organization integrations

Open **Integrations** at the organization level. For Jira, supply the approved base URL, a dedicated **Access token** and allowed project keys such as OPS, WEB. Choose **Test & save Jira**. **Disconnect Jira** affects other members who depend on the connection. For SSO verify the issuer, registered callback, domain and allowed networks before distributing the link.

Under **Self-hosted Git servers**, enter a name, select GitLab or GitHub Enterprise and provide the HTTPS installation URL. Select **Register server**. If the status is **Pending approval**, a site administrator must verify the address and choose **Approve server** in **Admin → Settings**. After approval it appears in the provider menu for projects in this organization. Project owners supply their own credentials.

## Project integrations

Use **Connect with GitHub** when OAuth is configured or add a read-only token. Select **Assign repositories** for each connection. Check the branch and area of every repository before assigning. Every current and future Space in the project inherits these selections. Configure analysis and webhooks separately in each Space. **Remove from project** clears the selected index and history across all Spaces. Older single-Space assignments keep their original visibility.

Use **Test & connect** for a new connection. Check the scope before **Test & replace**. For GitHub, paste the repository URL or enter owner/repository. For GitLab, filter by **Project name or group** and choose **Find repositories**. Review repository assignments before sharing indexed paths.

Use **Add a project source** for configured data such as **Requirement test result** or **Repository changes**. Check the permitted endpoint, then choose **Save source** and inspect the first refresh. See [integration configuration](#tenant) for server-side approvals.
