# Test a guarded payment

Use two saved service diagrams in the same practice space. You need edit access.

## Define the rule

Open **State machines → New state machine**. Rename the initial state Registered and the final state Paid. Rename the event Pay. In **Variables**, add a required Number named amount. Select the transition, add a condition and use the expression below.

```text
amount >= 100
```

Choose **Validate**. Resolve errors, then **Simulate** first with 50 and then 100. Reset between runs. Save the machine.

![State machine canvas and selected transition details](orbit-states.png)

## Connect the prototype

Open **Wireframes → New wireframe**. Create Checkout and Receipt frames. Insert a required numeric Input with data key amount and a Pay button. In **Flow** choose the saved machine.

- **Submit → Transition → Pay** checks the rule.
- **Success → Navigate → Receipt** displays the confirmation.
- **Error → Toast** explains the minimum payment.

![The connected wireframe screens and design tools](orbit-wireframes.png)

## Prove both paths

Play from Checkout. Try 50 and check that Checkout remains visible. Try 100 and check that Receipt opens. If both navigate, remove any unconditional Click navigation. If neither works, compare the input key with the machine variable and check its numeric type.
