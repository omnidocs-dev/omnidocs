# Compare data flow and deployment

The checkout process describes the business steps. A data flow orders the messages. A deployment view places the running services.

## Follow a message

Open **Data flows → Order checkout**. Start at the first numbered interaction. Select a connection, note its direction and read the payload before moving to the next step.

![Order checkout in the data flow explorer](flow.png)

## Locate the workload

Switch to **Deployment → Production deployment**. Find the inbound load balancer. Follow the connection into the cluster and identify the stateful service.

![The production deployment and the highlighted checkout path](deployment.webp)

## Check the result

Explain which component handles payment, which message reaches it and where its application runs. A missing deployment connection does not establish that the call never occurs. Check the source model with the owning team.
