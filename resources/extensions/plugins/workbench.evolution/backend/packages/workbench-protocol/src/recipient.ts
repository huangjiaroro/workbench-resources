export type ChatEmployee = { id: string; name: string; role?: string; avatarKey?: string };

export function mentionLabel(employee: ChatEmployee, employees: ChatEmployee[]): string {
  return employees.filter((item) => item.name === employee.name).length > 1
    ? `${employee.name}（${employee.id}）`
    : employee.name;
}

export function resolveRecipient(
  text: string,
  employees: ChatEmployee[],
  leaderId?: string | null
): {
  employee?: ChatEmployee;
  issue: string;
} {
  const targets = new Set<string>();
  const labels = employees
    .map((employee) => ({ employee, label: mentionLabel(employee, employees) }))
    .sort((a, b) => b.label.length - a.label.length);
  for (const match of text.matchAll(/(?:^|\s)@/gu)) {
    const rest = text.slice(match.index! + match[0].length);
    const target = labels.find(
      ({ label }) =>
        rest.startsWith(label) && (!rest[label.length] || /[\s，。,:：!?！？]/u.test(rest[label.length]!))
    );
    if (!target) return { issue: '请选择当前组织中的员工，或删除未完成的 @ 提及。' };
    targets.add(target.employee.id);
  }
  if (targets.size > 1) return { issue: '每条消息请指定一位员工；团队委派可交给主创安排。' };
  const employee = employees.find((item) => item.id === (targets.values().next().value ?? leaderId));
  return { employee, issue: employee ? '' : '请先配置可用的 Leader，或 @ 一位组织员工。' };
}
