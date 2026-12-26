# Follow an order through Orbit Commerce

A customer places an order. Which system takes the payment? Who owns the integration? Follow one order from the storefront to its payment adapter, then document the answer for your team.

## Choose your starting point

- **Exploring on your own?** Open the bundled Orbit Commerce example in local Studio. You can finish the checkout exercise without saving changes.
- **Invited to a team?** Sign in with the invited address, verify it and accept the invitation. Open the space in Explorer. Your team's model can have different names.
- **Setting up a team?** Start with [Create a team space](#team). Use a practice space before editing production documents.
- **Received a shared link?** Open the link. A restricted link requires the listed verified address. It only grants reading within the shared scope. Ask for membership to work on Pages.

## Read the canvas

![Orbit Commerce with its view tree on the left, model in the centre and selected item on the right](context.png)

1. Under **Architecture**, open **System context L1**. Find the customer and Commerce Platform.
2. Select the platform. Read **Docs** for its purpose and owner. Select **Relations** to find dependencies.
3. Select an arrow to inspect what crosses the boundary. Compare the direction with the action the customer initiated.

## Check your understanding

The platform owns checkout. A separate payment provider authorizes payment. Continue to [four architecture levels](#levels) to locate the implementation, or [trace the payment](#checkout) to see the business process first.
