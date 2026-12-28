import { octokit } from './octokit'
import { context } from '@actions/github'
import { CommittersDetails } from './interfaces'



type Identity = { name: string; user: { login: string; databaseId: number } | null }
type Commit = { author: Identity; committer: Identity }
type CommitsQuery = {
    repository: { pullRequest: { commits: { edges: { node: { commit: Commit } }[] } } }
}

export default async function getCommitters(): Promise<CommittersDetails[]> {
    try {
        let committers: CommittersDetails[] = []
        let filteredCommitters: CommittersDetails[] = []
        const response = await octokit.graphql<CommitsQuery>(`
        query($owner:String! $name:String! $number:Int! $cursor:String!){
            repository(owner: $owner, name: $name) {
            pullRequest(number: $number) {
                commits(first: 100, after: $cursor) {
                    totalCount
                    edges {
                        node {
                            commit {
                                author {
                                    email
                                    name
                                    user {
                                        id
                                        databaseId
                                        login
                                    }
                                }
                                committer {
                                    name
                                    user {
                                        id
                                        databaseId
                                        login
                                    }
                                }
                            }
                        }
                        cursor
                    }
                    pageInfo {
                        endCursor
                        hasNextPage
                    }
                }
            }
        }
    }`.replace(/ /g, ''), {
            owner: context.repo.owner,
            name: context.repo.repo,
            number: context.issue.number,
            cursor: ''
        })
        response.repository.pullRequest.commits.edges.forEach(edge => {
            const committer = extractUserFromCommit(edge.node.commit)
            const user: CommittersDetails = {
                name: 'login' in committer ? committer.login : committer.name,
                id: 'databaseId' in committer ? committer.databaseId || '' : '',
                pullRequestNo: context.issue.number
            }
            if (committers.length === 0 || committers.map((c) => {
                return c.name
            }).indexOf(user.name) < 0) {
                committers.push(user)
            }
        })
        filteredCommitters = committers.filter((committer) => {
            return committer.id !== 41898282
        })
        return filteredCommitters

    } catch (e) {
        throw new Error(`graphql call to get the committers details failed: ${e}`)
    }

}
const extractUserFromCommit = (commit: Commit) => commit.author.user || commit.committer.user || commit.author || commit.committer