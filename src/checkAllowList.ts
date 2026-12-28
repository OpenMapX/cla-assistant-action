import { CommittersDetails } from './interfaces'
import * as input from './shared/getInputs'

export function checkAllowList(committers: CommittersDetails[]): CommittersDetails[] {
    const allowList = input.getAllowListItem().split(',').map(item => {
        const pattern = item.trim()
        return pattern.includes('*')
            ? new RegExp(pattern.split('*').map(RegExp.escape).join('.*'))
            : pattern
    })
    return committers.filter(committer => !allowList.some(pattern =>
        typeof pattern === 'string' ? pattern === committer.name : pattern.test(committer.name)
    ))
}
