export type PlanStep = Readonly<{ id?: string; text: string; status: 'pending' | 'in_progress' | 'completed' }>;
export type ExecutionPlan = Readonly<{ steps: readonly PlanStep[]; explanation?: string }>;

/** Validate native plan data before it enters the shared event stream. */
export function executionPlan(value: unknown): ExecutionPlan {
  const plan = value as ExecutionPlan | null;
  if (!plan || !Array.isArray(plan.steps) ||
      plan.steps.some(step => !step || typeof step.text !== 'string' || !step.text.trim() ||
        !['pending', 'in_progress', 'completed'].includes(step.status) || step.id !== undefined && typeof step.id !== 'string') ||
      plan.explanation !== undefined && typeof plan.explanation !== 'string' ||
      JSON.stringify(plan).length > 100_000) throw new Error('Invalid native execution plan');
  return {steps: plan.steps.map(({id, text, status}) => ({...(id ? {id} : {}), text, status})),
    ...(plan.explanation ? {explanation: plan.explanation} : {})};
}
