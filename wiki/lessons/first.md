# Build a checkout model from scratch

Work in a new local space. The following actions change Markdown files. Keep the shared Orbit Commerce demo intact.

## Practice in the browser

Choose **Open Orbit practice** above to use a disposable model. Select **Containers L2 → Edit workspace → Add item**. Use these values.

| Field | Value | Why it matters |
| --- | --- | --- |
| Destination view | C2 Containers | Places the item in the selected system |
| Name | Order Monitor | The lab checks this exact name |
| Description | Observes the order queue. | Describes the component's job |
| Item type | Application / Service | Adds an independently running container |
| Technology | Go | Press Enter to confirm the selection |
| Stable ID | Keep the generated value | Links use this identity |

![Completed Add item form with the C2 destination, application type and Go technology](practice.png)

Scroll down to **Save to Markdown**. Look for the success message at the top. **Reset lab** discards the practice model. Exit practice before starting the permanent exercise below.

## Start with a boundary

1. Open **Spaces → New space**. Name the space Orbit lab. Open the system context view and identify the initial software system.
2. Choose **Edit workspace**. Turn off **Auto-save** to stage your first changes. Select the system and use **Edit selected** to describe the checkout responsibility.
3. Choose **Add item** in the context view. Select a person, name it Customer and describe the action they initiate. Apply to the draft.

## Describe the implementation

Open the system's next level. In Containers, add Web Storefront and Backend API. Record each responsibility and technology. Use **Draw connection** and drag the storefront's amber output to the API's teal input. Describe the request and select the protocol.

![A populated Orbit example showing the storefront and API. Your new lab has fewer items](containers.png)

## Review the files

Use **Review & save**. Check direction, labels and affected documents before saving. Reopen the space and select the connection. If its direction is reversed, delete the incorrect relationship and draw it again. In an unsaved draft, Undo reverses the latest operation. For saved changes, check [persistence and recovery](#editing).
