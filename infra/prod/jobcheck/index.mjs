// Lambda that checks the daily server jobs left their files in S3 and emails the alerts topic when not.
// No dependencies of its own; the AWS SDK v3 clients ship with the nodejs runtime and are loaded inside handler.

const EVENT_TABLES = ["user_events", "recommendation_events", "agent_activity"];

function kstDay(date) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function kstDates(now) {
  return {
    today: kstDay(now),
    yesterday: kstDay(new Date(now.getTime() - 24 * 60 * 60 * 1000)),
  };
}

export function expectedObjects(now, buckets) {
  const { today, yesterday } = kstDates(now);
  return [
    { bucket: buckets.backup, key: `postgres/lecta-${today}.dump`, nonEmpty: true },
    ...EVENT_TABLES.map((table) => ({
      bucket: buckets.events,
      key: `${table}/dt=${yesterday}/part.ndjson.gz`,
      nonEmpty: false,
    })),
  ];
}

// headSize returns the object size in bytes, or null when the object does not exist. Errors propagate.
export async function findMissing(expected, headSize) {
  const sizes = await Promise.all(expected.map((e) => headSize(e.bucket, e.key)));
  const missing = [];
  expected.forEach((e, i) => {
    const size = sizes[i];
    if (size === null || (e.nonEmpty && size === 0)) {
      missing.push(`s3://${e.bucket}/${e.key}`);
    }
  });
  return missing;
}

export function formatAlert(missing, dates) {
  const subject = `Lecta daily jobs: ${missing.length} file(s) missing`;
  const message = [
    `Missing or empty files (backup date ${dates.today}, events date ${dates.yesterday}):`,
    ...missing,
    "",
    "What to do: infra/README.md 7단계. Server logs: $HOME/backup-db.log, $HOME/export-events.log",
  ].join("\n");
  return { subject, message };
}

export async function handler() {
  const backup = process.env.BACKUP_BUCKET;
  const events = process.env.EVENTS_BUCKET;
  const topicArn = process.env.ALERTS_TOPIC_ARN;
  if (!backup || !events || !topicArn) {
    throw new Error("BACKUP_BUCKET, EVENTS_BUCKET and ALERTS_TOPIC_ARN must be set");
  }

  const { S3Client, ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const { SNSClient, PublishCommand } = await import("@aws-sdk/client-sns");
  const s3 = new S3Client({});
  const sns = new SNSClient({});

  // ListObjectsV2 instead of HeadObject: with only s3:ListBucket, HeadObject on a missing key
  // answers 403, which would look the same as a permission error.
  const headSize = async (bucket, key) => {
    const res = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: key, MaxKeys: 1 }));
    const hit = (res.Contents ?? []).find((o) => o.Key === key);
    return hit ? (hit.Size ?? 0) : null;
  };

  const now = new Date();
  const dates = kstDates(now);
  const missing = await findMissing(expectedObjects(now, { backup, events }), headSize);

  if (missing.length === 0) {
    console.log(JSON.stringify({ ok: true, ...dates }));
    return { ok: true };
  }

  const { subject, message } = formatAlert(missing, dates);
  await sns.send(new PublishCommand({ TopicArn: topicArn, Subject: subject, Message: message }));
  console.log(JSON.stringify({ ok: false, missing, ...dates }));
  return { ok: false, missing };
}
