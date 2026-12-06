// Local testing and Hub publication compile the same authoring sources.
import { importWorkbenchModule } from './workbench.mjs';
const source = await importWorkbenchModule('packages/resource-loader/src/template-source.ts');
export const { employeeTemplate, organizationTemplate } = source;
