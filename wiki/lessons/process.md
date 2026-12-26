# Model the checkout process

Use an editable practice space containing a payment component. A process explains business decisions. A manual flow explains ordered interactions between existing model items.

## Draw the process

1. In edit mode, choose **New process**. Enter Checkout and describe the successful path.
2. Use the BPMN palette to add a start event, Validate checkout, Authorize payment and an end event. Connect them in execution order.
3. Add a gateway after payment. Give each outgoing path a clear business outcome. Keep rejection separate from the paid order path.
4. Choose **Add pool** to enclose the process. Select the pool and use **Add lane below**. Move each task into its responsible lane.

5. Select Authorize payment and set **Linked model item** to Payment Adapter. Choose **Save process**. If review is required, submit the staged change. Reopen the process in reading mode and select the highlighted task.

![Orbit Commerce illustrates the successful payment path before adding a rejection branch](wiki-checkout.webp)

## Build the companion flow

Choose **New manual data flow → Create flow** after entering a name and description. Select **First item** beside Start. Choose Web Storefront, then **Add next item** and select Backend API. Inspect the direction. Save and reopen. Select an item and choose **Open in C4 model** to check its identity.

If an item is missing from the picker, verify that it exists in the underlying architecture. A task label alone does not create a C4 element.
