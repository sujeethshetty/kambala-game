import {raceServer} from '../server/http.mjs'
import {upstash} from '../server/redis.mjs'

export default raceServer(()=>upstash(process.env))
