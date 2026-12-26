const sequences = {
  levels: [
    'Zoom into the backend',
    'L2 · Container',
    'Backend API',
    'L3 · Component',
    'Checkout Handler',
    'L4 · Code',
    'Handler and request',
  ],
  format: [
    'Markdown workspace',
    'Project',
    'Name and home view',
    'Entities',
    'IDs and relationships',
    'Views',
    'Selected model items',
  ],
  import: [
    'Snapshot freshness',
    'Source DSL',
    'Save the source',
    'JSON export',
    'Match source digest',
    'Studio',
    'Check references',
  ],
  tenant: [
    'Integration scope',
    'Organization',
    'Identity and Jira',
    'Project',
    'Repository access',
    'Space',
    'Assigned sources',
  ],
  security: [
    'Recovery inputs',
    'Backup archive',
    'Database and files',
    'Separate keys',
    'Backup and service',
    'Isolated restore',
    'Verify access and data',
  ],
  upgrade: [
    'Safe upgrade rehearsal',
    'Copy',
    'Use isolated storage',
    'Upgrade',
    'Run compatibility checks',
    'Verify',
    'Compare data and links',
  ],
  changes: [
    'Follow a handbook release',
    'Read',
    'Choose the edition',
    'Practice',
    'Try an example',
    'Report',
    'Send feedback',
  ],
  review: [
    'Architecture review',
    'Editor',
    'Submit proposal',
    'Reviewer',
    'Inspect the difference',
    'Viewer',
    'Check published model',
  ],
  api: [
    'Checkout contracts',
    'API request',
    'Submit the order',
    'Payment',
    'Authorize payment',
    'Order paid',
    'Publish an event',
  ],
  lifecycle: [
    'Review ownership',
    'Team',
    'Own the source',
    'Editor',
    'Submit a version',
    'Reviewer',
    'Record a decision',
  ],
  release: [
    'Release evidence',
    'Requirement',
    'Define acceptance',
    'Test',
    'Record the outcome',
    'Release',
    'Freeze the sources',
  ],
  onboarding: [
    'New teammate path',
    'Context',
    'Identify the boundary',
    'Checkout',
    'Follow a payment',
    'Runbook',
    'Explain the response',
  ],
  transfer: [
    'Workspace transfer',
    'Source space',
    'Export as creator',
    'Destination',
    'Validate the import',
    'New space',
    'Check access and links',
  ],
  operations: [
    'Capacity check',
    'Users',
    'Confirm the plan',
    'Plans',
    'Inspect limits',
    'Resources',
    'Include archived items',
  ],
};
export function concept(id) {
  const [title, ...items] = sequences[id];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 210" role="img"><title>${title}</title>
 <rect width="840" height="210" rx="12" fill="#f3f7f5"/>
 <g font-family="system-ui,sans-serif" fill="#1e352f">
 <text x="30" y="40" font-weight="700" font-size="21">${title}</text>
 ${[0, 1, 2]
   .map(
     (i) => `<g transform="translate(${30 + i * 274},65)">
 <rect width="230" height="116" rx="10" stroke="#90aaa1" fill="${i === 1 ? '#ffe9b8' : '#fff'}"/>
 <text x="18" y="26" font-size="14" font-weight="bold" fill="#136958">0${i + 1}</text>
 <text x="18" y="59" font-size="20" font-weight="650">${items[i * 2]}</text>
 <text x="18" y="89" font-size="16">${items[i * 2 + 1]}</text>
 ${i < 2 ? '<path d="M239 58h25m-8-8 8 8-8 8" stroke="#136958" fill="none" stroke-width="2.5"/>' : ''}</g>`
   )
   .join('')}</g></svg>`;
}
