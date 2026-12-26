# Read the four C4 levels

Each level answers a different question. Use the same checkout example as you move down the hierarchy.

## L1 · Who uses the system?

Open **System context L1**. Identify the customer, the platform and the payment provider. Keep external systems outside the platform boundary.

![The backend API contains Checkout Handler. Its code view shows handler and request declarations](levels.svg)

## L2 · Where does checkout run?

Choose **Containers L2**. Trace the storefront call to the backend API. A container here means an application or data store. For its runtime placement, use Deployment.

![The Orbit containers and the connections between applications](containers.png)

## L3 · Which component owns payment?

Expand **Components L3** and select **API components**. Find Payment Adapter. Compare its responsibilities with the service that orchestrates checkout.

![Backend API broken down into components](components.png)

## L4 · Where is the code?

Expand **Code L4** and open **Backend checkout code**. Select a code element. Look for its repository and symbol before following the source link.

![The backend checkout code view](code.png)

## If a level is missing

Select the parent in edit mode. Use **Open next level** for an existing view or **Create next level** to add one. Check editing rights and hosted Code creation settings if the action is unavailable. See [editing](#editing).
