import { Page } from "@playwright/test";
import { pick } from "lodash";
import { BaseHandler } from "./base-handler";
import { TWEET_FIELDS } from "../utils/constants";

/**
 * Handler for Twitter tweet replies
 * Intercepts the TweetDetail API and extracts reply tweets from conversation threads
 */
export class RepliesHandler extends BaseHandler {
    private focalTweetId?: string;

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
    constructor(
        page: Page,
        filePath: string,
        dataFolder: string,
        targetCount: number,
        timeoutLimit: number = 20,
        delaySeconds: number = 1,
        delayEvery100Seconds: number = 1,
        focalTweetId?: string
    ) {
        super(page, filePath, dataFolder, targetCount, timeoutLimit, delaySeconds, delayEvery100Seconds);
        this.focalTweetId = focalTweetId;
    }

    /**
     * Get the URL pattern to listen for
     */
    protected getUrlPattern(): string {
        return "TweetDetail";
    }

    /**
     * Scroll the page and click "Show probable spam" or "Show more replies" if visible
     */
    protected override async scrollPage(): Promise<void> {
        try {
            const spamBtn = this.page.locator('text="Show probable spam"').first();
            if (await spamBtn.isVisible({ timeout: 500 }).catch(() => false)) {
                await spamBtn.click().catch(() => {});
                await this.page.waitForTimeout(500);
            }
        } catch {}

        try {
            const moreBtn = this.page.locator('text="Show more replies"').first();
            if (await moreBtn.isVisible({ timeout: 500 }).catch(() => false)) {
                await moreBtn.click().catch(() => {});
                await this.page.waitForTimeout(500);
            }
        } catch {}

        await super.scrollPage();
    }

    /**
     * Process the response data from TweetDetail API
     * Extracts all reply tweets from conversation thread entries,
     * skipping the original tweet itself and pagination cursors.
     */
    protected processResponseData(responseJson: any): any[] {
        const instructions = responseJson?.data?.threaded_conversation_with_injections_v2?.instructions
            || responseJson?.data?.threaded_conversation_with_injections?.instructions
            || [];

        if (!instructions || !Array.isArray(instructions)) {
            return [];
        }

        const replies: any[] = [];

        for (const instruction of instructions) {
            const isAddEntries = instruction.type === "TimelineAddEntries"
                || instruction.__typename === "TimelineAddEntries"
                || Array.isArray(instruction.entries);

            const isAddToModule = instruction.type === "TimelineAddToModule"
                || instruction.__typename === "TimelineAddToModule"
                || Array.isArray(instruction.moduleItems)
                || Array.isArray(instruction.module_items);

            let entriesOrItems: any[] = [];
            if (isAddEntries && Array.isArray(instruction.entries)) {
                entriesOrItems = instruction.entries;
            } else if (isAddToModule) {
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
                if (entryId.startsWith("cursor-")) continue;

                // Extract items from module or single entry
                const items = entry.content?.items || [];
                if (items.length > 0) {
                    for (const it of items) {
                        const itemContent = it.item?.content || it.item?.itemContent || it.content;
                        const tweetResult = itemContent?.tweet_results?.result;
                        const parsed = this.extractReplyFromTweetResult(tweetResult);
                        if (parsed) replies.push(parsed);
                    }
                } else {
                    // Single item entry
                    const itemContent = entry.content?.itemContent || entry.content?.item?.content || entry.content;
                    const tweetResult = itemContent?.tweet_results?.result;
                    const parsed = this.extractReplyFromTweetResult(tweetResult);
                    if (parsed) replies.push(parsed);
                }
            }
        }

        return replies;
    }

    /**
     * Extract a normalized reply object from a tweet_results.result GraphQL object
     */
    private extractReplyFromTweetResult(rawResult: any): any | null {
        if (!rawResult) return null;

        // Unwrap TweetWithVisibilityResults or similar wrappers
        const tweetObj = rawResult.__typename === "TweetWithVisibilityResults"
            ? rawResult.tweet
            : (rawResult.tweet || rawResult);

        if (!tweetObj) return null;

        const restId = tweetObj.rest_id || tweetObj.id_str || tweetObj.id || rawResult.rest_id;
        if (!restId) return null;

        // Skip focal tweet if restId matches focalTweetId
        if (this.focalTweetId && restId === this.focalTweetId) return null;

        // Legacy vs details/counts (GraphQL formats)
        const legacy = tweetObj.legacy || {};
        const details = tweetObj.details || {};
        const counts = tweetObj.counts || {};

        const fullText = tweetObj.note_tweet?.note_tweet_results?.result?.text
            || details.full_text
            || legacy.full_text
            || "";

        if (!fullText) return null;

        // User
        const userResult = tweetObj.core?.user_results?.result || rawResult.core?.user_results?.result;
        const userCore = userResult?.core;
        const userLegacy = userResult?.legacy;

        const userName = userCore?.name || userLegacy?.name || "";
        const userScreenName = userCore?.screen_name || userLegacy?.screen_name || "";
        const userLocation = (userResult?.location?.location || userLegacy?.location || "").replace(/,/g, " ").replace(/\n/g, " ");

        const followers = userResult?.relationship_counts?.followers ?? userLegacy?.followers_count ?? "";
        const following = userResult?.relationship_counts?.following ?? userLegacy?.friends_count ?? "";

        const favorite_count = legacy.favorite_count ?? counts.favorite_count ?? 0;
        const reply_count = legacy.reply_count ?? counts.reply_count ?? 0;
        const retweet_count = legacy.retweet_count ?? counts.retweet_count ?? 0;
        const quote_count = legacy.quote_count ?? counts.quote_count ?? 0;
        const bookmark_count = legacy.bookmark_count ?? counts.bookmark_count ?? 0;

        let createdAt = legacy.created_at;
        if (!createdAt && details.created_at_ms) {
            createdAt = new Date(Number(details.created_at_ms)).toUTCString();
        }

        const imageUrl = legacy.entities?.media?.[0]?.media_url_https
            || details.media_entities2?.[0]?.media_url_https
            || tweetObj.media_entities2?.[0]?.media_url_https
            || "";

        const viewsCount = tweetObj.views?.count || rawResult.views?.count || "";

        return {
            tweet: {
                ...legacy,
                id_str: restId,
                full_text: fullText,
                favorite_count,
                reply_count,
                retweet_count,
                quote_count,
                bookmark_count,
                created_at: createdAt || "",
                conversation_id_str: legacy.conversation_id_str || tweetObj.conversation_id_str || "",
                lang: legacy.lang || details.lang || "",
            },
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
    protected getFields(): string[] {
        return [...TWEET_FIELDS, "views_count"];
    }

    /**
     * Process an item for CSV output
     * @param item Item to process
     */
    protected processItemForCsv(item: any): Record<string, any> | null {
        if (!item?.tweet) return null;

        const tweet = pick(
            {
                ...item.tweet,
                id_str: item.rest_id || item.tweet.id_str,
                username: item.userScreenName || "",
                location: item.userLocation || "",
            },
            TWEET_FIELDS
        );

        const userScreenName = item.userScreenName || "i";
        tweet["full_text"] = this.cleanText(item.tweet.full_text);
        tweet["tweet_url"] = `https://twitter.com/${userScreenName}/status/${tweet.id_str}`;
        tweet["image_url"] = item.imageUrl || item.tweet.entities?.media?.[0]?.media_url_https || "";
        tweet["views_count"] = item.viewsCount || item.views?.count || "";
        tweet["followers"] = item.followers !== undefined && item.followers !== "" ? item.followers : (item.user?.relationship_counts?.followers ?? item.userDetail?.legacy?.followers_count ?? "");
        tweet["following"] = item.following !== undefined && item.following !== "" ? item.following : (item.user?.relationship_counts?.following ?? item.userDetail?.legacy?.friends_count ?? "");

        return pick(tweet, this.getFields());
    }

    /**
     * Get the name of the items being collected (for logging)
     */
    protected getItemName(): string {
        return "tweet replies";
    }

    /**
     * Get the unique ID of a tweet reply
     * @param item Tweet reply item
     */
    protected getUniqueId(item: any): string | null {
        return item.rest_id;
    }
}
