# Find the team behind a payment

Use the local Orbit Commerce demo. Reading the diagram is enough for this exercise.

## Find the authorization step

Open **Processes → Checkout process**. Start at Order placed and follow the arrows. The second activity, **Authorize payment**, sits between validation and saving the paid order.

![Checkout process with four highlighted tasks and the platform selected](wiki-checkout.webp)

## Inspect the implementation

Select **Authorize payment** on the canvas. Read the heading and the **Owner** field in the right panel.

![The selected activity opens Payment Adapter. Its owner is Commerce team](wiki-payment.webp)

1. **Processes** selects the workflow.
2. **Authorize payment** selects the linked activity.
3. **Payment Adapter** identifies the component. Under Docs the owner is **Commerce team**, and the technology is **Go · HTTP client**.

## Verify the link

Open **Relations** and locate the outbound provider call. If the panel still says Commerce Platform, select the activity itself. In your own process, check that the task has a model link. Selecting a diagram background cannot identify its implementation.
