# Document an API and its events

Use a service space where you can create pages and engineering records. Work with a sanitized local specification.

## Import the operation

1. In Pages choose **OpenAPI ↑**. Select OpenAPI 3 or Swagger 2 JSON or YAML, up to 500 KB and 300 HTTP operations.
2. Review the generated page. Find the checkout operation and verify the success and error responses. Resolve missing schema details manually. The importer does not fetch references.
3. Publish and open **Catalog → Decisions & APIs**. Check that the document type block sits immediately below the title if the entry is missing.

## Describe asynchronous delivery

Open **My workspace & engineering → Event catalog**. Record the order-paid channel, broker, owning team, payload schema, retry policy and dead-letter destination. For a multi-channel AsyncAPI document, specify the exact channel key and import one channel at a time.

## Test a schema change

In a second version, make an optional field mandatory. Compare the same channel and broker. Review the reported change with consumers before rollout. The documentation import never invokes the payment endpoint.
