import contract from '../runtime-contract.json' with {type:'json'};

export const runtimeContract=Object.freeze(contract);
export type RuntimeContract=typeof runtimeContract;

/** Current application components must share one release contract. */
export function assertRuntimeContract(value:unknown):void {
  const actual=value as Partial<RuntimeContract>|null;
  if(!actual||Object.entries(runtimeContract).some(([key,expected])=>actual[key as keyof RuntimeContract]!==expected))
    throw new Error('应用与后台版本不匹配，请重新安装完整的应用包。');
}
