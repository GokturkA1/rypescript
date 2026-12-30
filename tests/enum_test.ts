// playground/enum_test.ts
export enum FileAccess {
  Read = 1 << 0,    // 1
  Write = 1 << 1,   // 2
  Execute = 1 << 2, // 4
  All = (1 << 0) | (1 << 1) | (1 << 2) // 7
}

export function canWrite(permission: FileAccess): boolean {
  return (permission & FileAccess.Write) !== 0;
}

export function grantReadWrite(): FileAccess {
  return FileAccess.Read | FileAccess.Write;
}