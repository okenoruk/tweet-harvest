"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RepliesHandler = void 0;
const lodash_1 = require("lodash");
const base_handler_1 = require("./base-handler");
const constants_1 = require("../utils/constants");
/**
 * Handler for Twitter tweet replies
 * Intercepts the TweetDetail API and extracts reply tweets from conversation threads
 */
class RepliesHandler extends base_handler_1.BaseHandler {
    /**
     * Constructor for RepliesHandler
     * @param page Playwright page object
     * @param filePath Path to save the CSV file
     * @param dataFolder Folder to save the data
     * @param targetCount Target number of items to collect
     * @param timeoutLimit Number of timeouts before stopping
     * @param delaySeconds Delay between items in seconds
     * @param delayEvery100Seconds Delay after every 100 items in seconds
     * @param focalTweetId Optional ID of the focal tweet being replied to (to exclude from replies)
     */
    constructor(page, filePath, dataFolder, targetCount, timeoutLimit = 20, delaySeconds = 1, delayEvery100Seconds = 1, focalTweetId) {
        super(page, filePath, dataFolder, targetCount, timeoutLimit, delaySeconds, delayEvery100Seconds);
        this.focalTweetId = focalTweetId;
    }
    /**
     * Get the URL pattern to listen for
     */
    getUrlPattern() {
        return "TweetDetail";
    }
    /**
     * Scroll the page and click "Show probable spam" or "Show more replies" if visible
     */
    scrollPage() {
        const _super = Object.create(null, {
            scrollPage: { get: () => super.scrollPage }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const spamBtn = this.page.locator('text="Show probable spam"').first();
                if (yield spamBtn.isVisible({ timeout: 500 }).catch(() => false)) {
                    yield spamBtn.click().catch(() => { });
                    yield this.page.waitForTimeout(500);
                }
            }
            catch (_a) { }
            try {
                const moreBtn = this.page.locator('text="Show more replies"').first();
                if (yield moreBtn.isVisible({ timeout: 500 }).catch(() => false)) {
                    yield moreBtn.click().catch(() => { });
                    yield this.page.waitForTimeout(500);
                }
            }
            catch (_b) { }
            yield _super.scrollPage.call(this);
        });
    }
    /**
     * Process the response data from TweetDetail API
     * Extracts all reply tweets from conversation thread entries,
     * skipping the original tweet itself and pagination cursors.
     */
    processResponseData(responseJson) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
        const instructions = ((_b = (_a = responseJson === null || responseJson === void 0 ? void 0 : responseJson.data) === null || _a === void 0 ? void 0 : _a.threaded_conversation_with_injections_v2) === null || _b === void 0 ? void 0 : _b.instructions)
            || ((_d = (_c = responseJson === null || responseJson === void 0 ? void 0 : responseJson.data) === null || _c === void 0 ? void 0 : _c.threaded_conversation_with_injections) === null || _d === void 0 ? void 0 : _d.instructions)
            || [];
        if (!instructions || !Array.isArray(instructions)) {
            return [];
        }
        const replies = [];
        for (const instruction of instructions) {
            const isAddEntries = instruction.type === "TimelineAddEntries"
                || instruction.__typename === "TimelineAddEntries"
                || Array.isArray(instruction.entries);
            const isAddToModule = instruction.type === "TimelineAddToModule"
                || instruction.__typename === "TimelineAddToModule"
                || Array.isArray(instruction.moduleItems)
                || Array.isArray(instruction.module_items);
            let entriesOrItems = [];
            if (isAddEntries && Array.isArray(instruction.entries)) {
                entriesOrItems = instruction.entries;
            }
            else if (isAddToModule) {
                entriesOrItems = [{
                        entryId: instruction.moduleEntryId || instruction.module_entry_id || "module",
                        content: {
                            items: instruction.moduleItems || instruction.module_items,
                        },
                    }];
            }
            for (const entry of entriesOrItems) {
                const entryId = entry.entryId || entry.entry_id || "";
                // Skip focal tweet entry
                if (this.focalTweetId && (entryId === `tweet-${this.focalTweetId}` || entryId === this.focalTweetId)) {
                    continue;
                }
                // Skip cursor entries
                if (entryId.startsWith("cursor-"))
                    continue;
                // Extract items from module or single entry
                const items = ((_e = entry.content) === null || _e === void 0 ? void 0 : _e.items) || [];
                if (items.length > 0) {
                    for (const it of items) {
                        const itemContent = ((_f = it.item) === null || _f === void 0 ? void 0 : _f.content) || ((_g = it.item) === null || _g === void 0 ? void 0 : _g.itemContent) || it.content;
                        const tweetResult = (_h = itemContent === null || itemContent === void 0 ? void 0 : itemContent.tweet_results) === null || _h === void 0 ? void 0 : _h.result;
                        const parsed = this.extractReplyFromTweetResult(tweetResult);
                        if (parsed)
                            replies.push(parsed);
                    }
                }
                else {
                    // Single item entry
                    const itemContent = ((_j = entry.content) === null || _j === void 0 ? void 0 : _j.itemContent) || ((_l = (_k = entry.content) === null || _k === void 0 ? void 0 : _k.item) === null || _l === void 0 ? void 0 : _l.content) || entry.content;
                    const tweetResult = (_m = itemContent === null || itemContent === void 0 ? void 0 : itemContent.tweet_results) === null || _m === void 0 ? void 0 : _m.result;
                    const parsed = this.extractReplyFromTweetResult(tweetResult);
                    if (parsed)
                        replies.push(parsed);
                }
            }
        }
        return replies;
    }
    /**
     * Extract a normalized reply object from a tweet_results.result GraphQL object
     */
    extractReplyFromTweetResult(rawResult) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u;
        var _v, _w, _x, _y, _z, _0, _1, _2, _3, _4, _5, _6, _7, _8;
        if (!rawResult)
            return null;
        // Unwrap TweetWithVisibilityResults or similar wrappers
        const tweetObj = rawResult.__typename === "TweetWithVisibilityResults"
            ? rawResult.tweet
            : (rawResult.tweet || rawResult);
        if (!tweetObj)
            return null;
        const restId = tweetObj.rest_id || tweetObj.id_str || tweetObj.id || rawResult.rest_id;
        if (!restId)
            return null;
        // Skip focal tweet if restId matches focalTweetId
        if (this.focalTweetId && restId === this.focalTweetId)
            return null;
        // Legacy vs details/counts (GraphQL formats)
        const legacy = tweetObj.legacy || {};
        const details = tweetObj.details || {};
        const counts = tweetObj.counts || {};
        const fullText = ((_c = (_b = (_a = tweetObj.note_tweet) === null || _a === void 0 ? void 0 : _a.note_tweet_results) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.text)
            || details.full_text
            || legacy.full_text
            || "";
        if (!fullText)
            return null;
        // User
        const userResult = ((_e = (_d = tweetObj.core) === null || _d === void 0 ? void 0 : _d.user_results) === null || _e === void 0 ? void 0 : _e.result) || ((_g = (_f = rawResult.core) === null || _f === void 0 ? void 0 : _f.user_results) === null || _g === void 0 ? void 0 : _g.result);
        const userCore = userResult === null || userResult === void 0 ? void 0 : userResult.core;
        const userLegacy = userResult === null || userResult === void 0 ? void 0 : userResult.legacy;
        const userName = (userCore === null || userCore === void 0 ? void 0 : userCore.name) || (userLegacy === null || userLegacy === void 0 ? void 0 : userLegacy.name) || "";
        const userScreenName = (userCore === null || userCore === void 0 ? void 0 : userCore.screen_name) || (userLegacy === null || userLegacy === void 0 ? void 0 : userLegacy.screen_name) || "";
        const userLocation = (((_h = userResult === null || userResult === void 0 ? void 0 : userResult.location) === null || _h === void 0 ? void 0 : _h.location) || (userLegacy === null || userLegacy === void 0 ? void 0 : userLegacy.location) || "").replace(/,/g, " ").replace(/\n/g, " ");
        const followers = (_w = (_v = (_j = userResult === null || userResult === void 0 ? void 0 : userResult.relationship_counts) === null || _j === void 0 ? void 0 : _j.followers) !== null && _v !== void 0 ? _v : userLegacy === null || userLegacy === void 0 ? void 0 : userLegacy.followers_count) !== null && _w !== void 0 ? _w : "";
        const following = (_y = (_x = (_k = userResult === null || userResult === void 0 ? void 0 : userResult.relationship_counts) === null || _k === void 0 ? void 0 : _k.following) !== null && _x !== void 0 ? _x : userLegacy === null || userLegacy === void 0 ? void 0 : userLegacy.friends_count) !== null && _y !== void 0 ? _y : "";
        const favorite_count = (_0 = (_z = legacy.favorite_count) !== null && _z !== void 0 ? _z : counts.favorite_count) !== null && _0 !== void 0 ? _0 : 0;
        const reply_count = (_2 = (_1 = legacy.reply_count) !== null && _1 !== void 0 ? _1 : counts.reply_count) !== null && _2 !== void 0 ? _2 : 0;
        const retweet_count = (_4 = (_3 = legacy.retweet_count) !== null && _3 !== void 0 ? _3 : counts.retweet_count) !== null && _4 !== void 0 ? _4 : 0;
        const quote_count = (_6 = (_5 = legacy.quote_count) !== null && _5 !== void 0 ? _5 : counts.quote_count) !== null && _6 !== void 0 ? _6 : 0;
        const bookmark_count = (_8 = (_7 = legacy.bookmark_count) !== null && _7 !== void 0 ? _7 : counts.bookmark_count) !== null && _8 !== void 0 ? _8 : 0;
        let createdAt = legacy.created_at;
        if (!createdAt && details.created_at_ms) {
            createdAt = new Date(Number(details.created_at_ms)).toUTCString();
        }
        const imageUrl = ((_o = (_m = (_l = legacy.entities) === null || _l === void 0 ? void 0 : _l.media) === null || _m === void 0 ? void 0 : _m[0]) === null || _o === void 0 ? void 0 : _o.media_url_https)
            || ((_q = (_p = details.media_entities2) === null || _p === void 0 ? void 0 : _p[0]) === null || _q === void 0 ? void 0 : _q.media_url_https)
            || ((_s = (_r = tweetObj.media_entities2) === null || _r === void 0 ? void 0 : _r[0]) === null || _s === void 0 ? void 0 : _s.media_url_https)
            || "";
        const viewsCount = ((_t = tweetObj.views) === null || _t === void 0 ? void 0 : _t.count) || ((_u = rawResult.views) === null || _u === void 0 ? void 0 : _u.count) || "";
        return {
            tweet: Object.assign(Object.assign({}, legacy), { id_str: restId, full_text: fullText, favorite_count,
                reply_count,
                retweet_count,
                quote_count,
                bookmark_count, created_at: createdAt || "", conversation_id_str: legacy.conversation_id_str || tweetObj.conversation_id_str || "", lang: legacy.lang || details.lang || "" }),
            user: userResult,
            userDetail: userResult,
            views: tweetObj.views || rawResult.views,
            rest_id: restId,
            userName,
            userScreenName,
            userLocation,
            followers,
            following,
            viewsCount,
            imageUrl,
        };
    }
    /**
     * Get the fields to extract
     */
    getFields() {
        return [...constants_1.TWEET_FIELDS, "views_count"];
    }
    /**
     * Process an item for CSV output
     * @param item Item to process
     */
    processItemForCsv(item) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
        var _o, _p, _q, _r;
        if (!(item === null || item === void 0 ? void 0 : item.tweet))
            return null;
        const tweet = (0, lodash_1.pick)(Object.assign(Object.assign({}, item.tweet), { id_str: item.rest_id || item.tweet.id_str, username: item.userScreenName || "", location: item.userLocation || "" }), constants_1.TWEET_FIELDS);
        const userScreenName = item.userScreenName || "i";
        tweet["full_text"] = this.cleanText(item.tweet.full_text);
        tweet["tweet_url"] = `https://twitter.com/${userScreenName}/status/${tweet.id_str}`;
        tweet["image_url"] = item.imageUrl || ((_c = (_b = (_a = item.tweet.entities) === null || _a === void 0 ? void 0 : _a.media) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.media_url_https) || "";
        tweet["views_count"] = item.viewsCount || ((_d = item.views) === null || _d === void 0 ? void 0 : _d.count) || "";
        tweet["followers"] = item.followers !== undefined && item.followers !== "" ? item.followers : ((_p = (_o = (_f = (_e = item.user) === null || _e === void 0 ? void 0 : _e.relationship_counts) === null || _f === void 0 ? void 0 : _f.followers) !== null && _o !== void 0 ? _o : (_h = (_g = item.userDetail) === null || _g === void 0 ? void 0 : _g.legacy) === null || _h === void 0 ? void 0 : _h.followers_count) !== null && _p !== void 0 ? _p : "");
        tweet["following"] = item.following !== undefined && item.following !== "" ? item.following : ((_r = (_q = (_k = (_j = item.user) === null || _j === void 0 ? void 0 : _j.relationship_counts) === null || _k === void 0 ? void 0 : _k.following) !== null && _q !== void 0 ? _q : (_m = (_l = item.userDetail) === null || _l === void 0 ? void 0 : _l.legacy) === null || _m === void 0 ? void 0 : _m.friends_count) !== null && _r !== void 0 ? _r : "");
        return (0, lodash_1.pick)(tweet, this.getFields());
    }
    /**
     * Get the name of the items being collected (for logging)
     */
    getItemName() {
        return "tweet replies";
    }
    /**
     * Get the unique ID of a tweet reply
     * @param item Tweet reply item
     */
    getUniqueId(item) {
        return item.rest_id;
    }
}
exports.RepliesHandler = RepliesHandler;
