# State machines in Studio

In a service workspace, open **State machines** and choose **New state machine**. The starter has a Draft state, a Complete event and a Completed final state.

1. Select a state to edit its name, color and rules under **Details**. Pick a rule from **Add a rule** or write one per line. Existing rules are available to reuse. Entry, exit and timeout information is under **Actions**. Choose **Initial state** to move the start marker. A final state cannot have outgoing transitions.
2. Drag a state's right handle to another state's left handle. Alternatively, use **Add transition**, choose the endpoints, enter the event name and click **Create transition**. Click an event on the canvas or in the transition list to edit it.
3. Open **Sources** on a state or transition and select a workspace item. The canvas shows the source type and name on the state or beside the event. Click a link to open its source. Removing the last assignment keeps the link under **Diagram sources**. Use **Manage sources** to remove it from the entire diagram.
4. Choose **Validate**. Errors block saving and simulation. Warnings allow unfinished paths and intentionally continuous lifecycles. Reachability checks follow the arrows without evaluating guards.
5. Choose **Simulate** to try events, including on an unsaved draft. **Reset simulation** returns to the initial state and clears the local history.

## Variables and guards

Choose **Variables → Add variable**. Define a local Number, Integer, String, Boolean or Enum, or select a table column, an API operation field or an event payload field. Set a default or mark the input required. Save the variable and then save the diagram. Renaming a variable updates its guard references. Remove those references before deleting the variable.

A source selection copies the field definition and stores its path and a workspace link. Reselect the field to refresh its definition. The simulator uses test inputs. It does not retrieve production records or call APIs. The field picker reads scalar schema properties, including nested fields and local schema references. Give nested fields distinct flat variable names. External schema references are not fetched.

Select a transition and choose **Add condition**. Choose a variable, an operator and a literal or compatible variable. **AND** takes precedence over **OR**. Use **Edit expression** for text input. Quote string literals. Numeric variables support ordering. For other types use `==` or `!=`.

For example, define Number variables `amount` and `total` and a Boolean `approved`. Set the Complete guard to `amount >= total AND approved == true`. In **Simulate**, enter 150, 100 and false. Switch approved to true to enable Complete. **Advanced JSON** accepts the same inputs as a flat JSON object. If a value is omitted, its default applies. Required fields without defaults must be provided. When multiple transitions share an event, exactly one guard must pass.

The simulator displays entry, exit and transition actions and published events in the history. Rules and timeouts are documentation. Simulation input and history are temporary. Editing a guard during a run updates the diagram draft. Changing a past transition resets the run.

Diagrams saved before Variables was introduced infer initial variable definitions from existing guards when opened. Review inferred types before saving, particularly for comparisons between two variables.
