# Draw a checkout conversation

Open a service space as an editor. Identify the storefront, backend and payment adapter in the model first.

## Add a call and reply

1. Choose **Sequence diagrams → New sequence**. Pick the participants in reading order.
2. Select **Call**, select the storefront and then the backend. Type Submit order on the arrow.
3. Add a call from the backend to Payment Adapter. Use the return arrow for the result. Choose **Event** for a notification sent after acceptance.

![The Orbit checkout participants, messages and replies](orbit-sequence.png)

## Fix the order

Drag the grip on a message or use its up and down buttons. Right-click a message to wrap it in logic. For a self-call, select the same participant twice. If a message is invalid, check the participant list and source links in **Advanced**. Save and reopen to verify the order.
