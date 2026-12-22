/** "AdminExtensions" reads better as "Admin Extensions". Initials stay together: "Selective EAC". */
export const moduleTitle = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2')
