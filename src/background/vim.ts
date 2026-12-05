import { messageActiveTab } from "@src/lib/messaging"
import { vimCommands } from "@src/lib/vim/commands"

type cmdsType = typeof vimCommands
type ArgumentsType<T> = T extends (elem, ...args: infer U) => any ? U : never

export const VimCmds = new Proxy(vimCommands as any, {
    get(target, property) {
        if (typeof property === "string" && property in target) {
            return (...args) =>
                messageActiveTab("editorfn_vim", property, args)
        }
        return target[property]
    },
}) as {
    [k in keyof cmdsType]: (
        ...args: ArgumentsType<cmdsType[k]>
    ) => Promise<ReturnType<cmdsType[k]>>
}
