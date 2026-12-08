/**
 * Mobile re-export — shared smart-list logic lives in lib/tasks/smart-lists.
 * IssueDto is structurally compatible with SmartListIssue.
 */
export {
  TASK_SMART_BUCKETS,
  TASK_SMART_LIST_META,
  createDefaultsForBucket,
  isTaskSmartBucket,
  issueInSmartBucket,
  issuesForSmartBucket,
  localTodayIso,
  searchIssues,
  somedayReviewDateIso,
  smartListCounts,
  type TaskSmartBucket,
  type TaskSmartListMeta,
} from "@/lib/tasks/smart-lists";
