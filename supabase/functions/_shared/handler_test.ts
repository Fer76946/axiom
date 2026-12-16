import { createHandler } from "./handler.ts";
import { hashToken } from "./validation.ts";
function assert(value: unknown, message = "Assertion failed"): asserts value {
  if (!value) throw new Error(message);
}
const studentA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const studentB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const row = {
  id: studentA,
  name: "Yoyo",
  subject: "Science",
  section: "6A",
  access_code: "0123456",
  grades: [{ grade: 89 }],
};
const token = "a".repeat(64);
const browserId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const request = (body: object, bearer?: string) =>
  new Request("http://localhost/axiom-api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify(body),
  });
async function withDatabase(
  run: (
    calls: { url: string; method: string; body: string }[],
  ) => Promise<void>,
  overrides: Record<string, unknown> = {},
) {
  const previous = globalThis.fetch;
  const oldUrl = Deno.env.get("SUPABASE_URL");
  const oldKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  Deno.env.set("SUPABASE_URL", "http://axiom-test.invalid");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "server-test-key");
  const calls: { url: string; method: string; body: string }[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const options = init as { method?: string; body?: unknown } | undefined;
    const method = options?.method ?? "GET";
    calls.push({ url, method, body: String(options?.body ?? "") });
    let data: unknown = null;
    if (url.includes("/auth/v1/user")) {
      data = {
        id: "teacher-id",
        aud: "authenticated",
        role: "authenticated",
        email: "teacher@example.com",
      };
    } else if (url.includes("/profiles")) data = { role: "teacher" };
    else if (url.includes("/rpc/axiom_student_login")) data = {
      status: "ok", expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
      student: { id: studentA, name: row.name, subject: row.subject, section: row.section },
    };
    else if (url.includes("/student_sessions")) {
      data = method === "GET" ? { student_id: studentA } : null;
    } else if (url.includes("/students")) data = row;
    else if (url.includes("/assessments")) data = [];
    for (const [path, value] of Object.entries(overrides)) {
      if (url.includes(path)) data = typeof value === "function" ? value({ url, method, body: String(options?.body ?? "") }) : value;
    }
    if (data instanceof Response) return data;
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    await run(calls);
  } finally {
    globalThis.fetch = previous;
    if (oldUrl) Deno.env.set("SUPABASE_URL", oldUrl);
    else Deno.env.delete("SUPABASE_URL");
    if (oldKey) Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", oldKey);
    else Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
  }
}
Deno.test("student token resolves rightful identity despite forged browser student ID", async () => {
  await withDatabase(async (calls) => {
    const result = await createHandler()(
      request({
        action: "getStudentGrades",
        studentToken: token,
        studentId: studentB,
      }),
    );
    assert(result.status === 200);
    const data = await result.json();
    assert(data.student.id === studentA && data.overallGrade === 89);
    assert(!("accessCode" in data.student));
    assert(
      !calls.some((call) =>
        call.url.includes(studentB) || call.body.includes(studentB)
      ),
    );
    assert(
      calls.filter((call) =>
        call.url.includes("/students") || call.url.includes("/assessments")
      ).every((call) => call.url.includes(studentA)),
    );
  });
});
Deno.test("unknown or expired student session cannot read grades", async () => {
  await withDatabase(async (calls) => {
    const result = await createHandler()(
      request({ action: "getStudentGrades", studentToken: token }),
    );
    assert(result.status === 401);
    assert(
      !calls.some((call) =>
        call.url.includes("/students") || call.url.includes("/assessments")
      ),
    );
    assert(calls[0].url.includes("expires_at=gt."));
  }, { "/student_sessions": null });
});
Deno.test("student ID alone cannot read grades", async () => {
  await withDatabase(async (calls) => {
    assert(
      (await createHandler()(
        request({ action: "getStudentGrades", studentId: studentB }),
      )).status === 401,
    );
    assert(calls.length === 0);
  });
});
Deno.test("all teacher actions reject unauthenticated student sessions", async () => {
  await withDatabase(async (calls) => {
    for (
      const action of [
        "getStudents",
        "getStudentById",
        "createStudent",
        "importStudents",
        "exportStudents",
        "deleteStudent",
        "resetStudentAccessCode",
        "updateStudentClass",
        "updateStudentName",
        "updateOverallGrade",
        "getAssessments",
        "createAssessment",
        "updateAssessment",
        "deleteAssessment",
        "getTestsQuizzes",
        "getTestQuiz",
        "saveTestQuiz",
        "saveTestQuizScores",
        "deleteTestQuiz",
        "getStudentTestsQuizzes",
      ]
    ) {
      assert(
        (await createHandler()(
          request({ action, studentToken: token, studentId: studentA }),
        )).status === 401,
        action,
      );
    }
    assert(calls.length === 0);
  });
});
Deno.test("authenticated non-teacher cannot mutate student data", async () => {
  await withDatabase(async (calls) => {
    assert(
      (await createHandler()(
        request({ action: "deleteStudent", studentId: studentA }, "user-jwt"),
      )).status === 403,
    );
    assert(!calls.some((call) => call.url.includes("axiom_delete_student")));
  }, { "/profiles": { role: "student" } });
});
Deno.test("teacher renames only the selected student while preserving class, access code, and grades", async () => {
  const name = "José García 李四";
  await withDatabase(async (calls) => {
    const result = await createHandler()(request({
      action: "updateStudentName", studentId: studentA,
      name: "  Jose\u0301 García 李四  ", subject: "Other", access_code: "9999999",
    }, "teacher-jwt"));
    assert(result.status === 200);
    const data = await result.json();
    assert(data.id === studentA && data.name === name);
    assert(data.subject === row.subject && data.section === row.section);
    assert(data.accessCode === row.access_code && data.overallGrade === 89);
    const writes = calls.filter(call => call.method !== "GET");
    assert(writes.length === 1 && writes[0].method === "PATCH");
    assert(writes[0].url.includes(`/students?id=eq.${studentA}`));
    assert(JSON.stringify(JSON.parse(writes[0].body)) === JSON.stringify({ name }));
  }, { "/students": { ...row, name } });
});
Deno.test("invalid name or student ID cannot reach a rename write", async () => {
  await withDatabase(async (calls) => {
    for (const fields of [
      { studentId: studentA, name: "   " },
      { studentId: studentA, name: "a".repeat(121) },
      { studentId: studentA, name: 123 },
      { studentId: "invalid", name: "Alice" },
    ]) {
      const result = await createHandler()(request({ action: "updateStudentName", ...fields }, "teacher-jwt"));
      assert(result.status === 400);
    }
    assert(!calls.some(call => call.method !== "GET"));
  });
});
Deno.test("rename rejects authenticated non-teachers", async () => {
  await withDatabase(async (calls) => {
    const result = await createHandler()(request({ action: "updateStudentName", studentId: studentA, name: "Alice" }, "user-jwt"));
    assert(result.status === 403);
    assert(!calls.some(call => call.url.includes("/students")));
  }, { "/profiles": { role: "student" } });
});
Deno.test("rename reports a missing student", async () => {
  await withDatabase(async () => {
    const result = await createHandler()(request({ action: "updateStudentName", studentId: studentA, name: "Alice" }, "teacher-jwt"));
    assert(result.status === 404);
  }, { "/students": null });
});
Deno.test("invalid overall grade does not reach a write query", async () => {
  await withDatabase(async (calls) => {
    assert(
      (await createHandler()(
        request({
          action: "updateOverallGrade",
          studentId: studentA,
          grade: 101,
        }, "teacher-jwt"),
      )).status === 400,
    );
    assert(!calls.some((call) => call.url.includes("/grades")));
  });
});
Deno.test("student logout revokes only the hashed token and is idempotent", async () => {
  await withDatabase(async (calls) => {
    for (let i = 0; i < 2; i++) {
      assert(
        (await createHandler()(
          request({ action: "studentLogout", studentToken: token }),
        )).status === 200,
      );
    }
    const hash = await hashToken(token);
    assert(
      calls.length === 2 &&
        calls.every((call) =>
          call.method === "DELETE" && call.url.includes(hash) &&
          !call.url.includes(token)
        ),
    );
  });
});
Deno.test("both login endpoints use the atomic RPC and only return the raw token to the client", async () => {
  for (const fixedAction of ["studentLogin", undefined]) {
    await withDatabase(async (calls) => {
      const result = await createHandler(fixedAction)(
        request({ action: "studentLogin", accessCode: "0123456", browserId }),
      );
      assert(result.status === 200);
      const data = await result.json();
      assert(data.student.id === studentA && /^[a-f0-9]{64}$/.test(data.token));
      assert(Date.parse(data.expiresAt) > Date.now());
      assert(!("accessCode" in data.student));
      assert(calls.length === 1 && calls[0].url.endsWith("/rpc/axiom_student_login"));
      const payload = JSON.parse(calls[0].body);
      assert(payload.p_access_code === "0123456");
      assert(payload.p_browser_key === await hashToken(`student-login:${browserId}`));
      assert(payload.p_token_hash === await hashToken(data.token));
      assert(!calls[0].body.includes(data.token) && !calls[0].body.includes(browserId));
    });
  }
});
Deno.test("invalid authentication is generic and cooldown includes retry metadata", async () => {
  for (const fixedAction of ["studentLogin", undefined]) {
    await withDatabase(async (calls) => {
      const result = await createHandler(fixedAction)(request({ action: "studentLogin", accessCode: "9999999", browserId }));
      assert(result.status === 401);
      assert((await result.json()).error === "Unable to sign in. Check your access code and try again.");
      assert(calls.length === 1 && !calls[0].url.includes("/students"));
    }, { "/rpc/axiom_student_login": { status: "invalid" } });
    await withDatabase(async (calls) => {
      // Even a correct code cannot bypass an active browser cooldown.
      const result = await createHandler(fixedAction)(request({ action: "studentLogin", accessCode: "0123456", browserId }));
      assert(result.status === 429 && result.headers.get("Retry-After") === "137");
      assert(result.headers.get("Access-Control-Expose-Headers")?.includes("Retry-After"));
      const data = await result.json();
      assert(data.retryAfterSeconds === 137 && !data.token && !data.student);
      assert(calls.length === 1);
    }, { "/rpc/axiom_student_login": { status: "blocked", retryAfterSeconds: 137 } });
  }
});
Deno.test("missing or malformed browser identifiers cannot bypass the limiter", async () => {
  await withDatabase(async (calls) => {
    for (const id of [undefined, "", "unknown", "a".repeat(10000), studentA.replace("4aaa", "1aaa")]) {
      for (const fixedAction of ["studentLogin", undefined]) {
        const result = await createHandler(fixedAction)(request({ action: "studentLogin", accessCode: "0123456", browserId: id }));
        assert(result.status === 400);
      }
    }
    assert(calls.length === 0);
  });
});
Deno.test("malformed access codes still reach failure accounting without coercion", async () => {
  await withDatabase(async (calls) => {
    for (const accessCode of [undefined, 1234567, "123456", "12345678", " 0123456", "abcdefg"]) {
      const result = await createHandler("studentLogin")(request({ accessCode, browserId }));
      assert(result.status === 401);
      assert(JSON.parse(calls.at(-1)!.body).p_access_code === null);
    }
  }, { "/rpc/axiom_student_login": { status: "invalid" } });
});
Deno.test("IP headers do not affect browser buckets and UUID casing cannot create a new bucket", async () => {
  await withDatabase(async (calls) => {
    for (const [index, id] of [browserId, browserId.toUpperCase()].entries()) {
      const req = request({ accessCode: "0123456", browserId: id });
      req.headers.set("x-forwarded-for", `192.0.2.${index + 1}`);
      req.headers.set("x-real-ip", `198.51.100.${index + 1}`);
      assert((await createHandler("studentLogin")(req)).status === 200);
    }
    const keys = calls.map(call => JSON.parse(call.body).p_browser_key);
    assert(keys.length === 2 && keys[0] === keys[1]);
  });
});
Deno.test("database failure fails closed without exposing error details", async () => {
  await withDatabase(async (calls) => {
    const result = await createHandler("studentLogin")(request({ accessCode: "0123456", browserId }));
    assert(result.status === 503);
    assert(!(await result.text()).includes("private database error"));
    assert(calls.length === 1);
  }, { "/rpc/axiom_student_login": new Response(JSON.stringify({ message: "private database error" }), { status: 500 }) });
});
Deno.test("teacher creates student with numeric code and no Auth/profile account", async () => {
  await withDatabase(async (calls) => {
    assert(
      (await createHandler("createStudent")(
        request(
          { name: "Yoyo", subject: "Science", section: "6A" },
          "teacher-jwt",
        ),
      )).status === 200,
    );
    const insert = calls.find((call) =>
      call.url.includes("/students") && call.method === "POST"
    );
    assert(insert);
    const payload = JSON.parse(insert.body);
    assert(/^\d{7}$/.test(payload.access_code));
    assert(
      !calls.some((call) =>
        call.url.includes("/auth/v1/admin") ||
        call.url.includes("/profiles") && call.method !== "GET"
      ),
    );
  });
});

Deno.test("overall grade save sets its timestamp and uses student_id conflict key", async () => {
  await withDatabase(async (calls) => {
    const result = await createHandler()(
      request(
        { action: "updateOverallGrade", studentId: studentA, grade: 89 },
        "teacher-jwt",
      ),
    );
    assert(result.status === 200);
    const write = calls.find((call) =>
      call.url.includes("/grades") && call.method === "POST"
    );
    assert(write && write.url.includes("on_conflict=student_id"));
    const body = JSON.parse(write.body);
    assert(body.student_id === studentA && body.grade === 89);
    assert(Number.isFinite(Date.parse(body.updated_at)));
  });
});

type DatabaseCall = { url: string; method: string; body: string };
async function withCsvDatabase(
  run: (rows: typeof row[], calls: DatabaseCall[]) => Promise<void>,
  options: { initial?: typeof row[]; collisions?: number; failName?: string } = {},
) {
  const rows = [...(options.initial ?? [])];
  let collisions = options.collisions ?? 0;
  await withDatabase(calls => run(rows, calls), {
    "/students": (call: DatabaseCall) => {
      const url = new URL(call.url);
      if (call.method === "POST") {
        const input = JSON.parse(call.body);
        if (input.name === options.failName) return new Response(JSON.stringify({ code: "XX000", message: "Private database failure" }), { status: 500 });
        if (collisions-- > 0 || rows.some(item => item.id === input.id || item.access_code === input.access_code)) {
          return new Response(JSON.stringify({ code: "23505", message: "Unique constraint" }), { status: 409 });
        }
        const created = { ...input, grades: [] };
        rows.push(created);
        return created;
      }
      const id = url.searchParams.get("id")?.slice(3);
      if (id) return rows.find(item => item.id === id) ?? null;
      const filtered = rows.filter(item => ["subject", "section"].every(key => {
        const value = url.searchParams.get(key);
        return !value || item[key as "subject" | "section"] === value.slice(3);
      }));
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 1000);
      return filtered.slice(offset, offset + limit);
    },
  });
}
const importRecord = (name: string, section = "6A") => ({
  id: crypto.randomUUID(), name, subject: "Science", section, confirmDistinct: false,
});
const importRequest = (records: object[]) => request({ action: "importStudents", records }, "teacher-jwt");

Deno.test("CSV import validates each row, preserves Unicode/classes, and reports partial failures", async () => {
  await withCsvDatabase(async (rows, calls) => {
    const records = [importRecord("王小明"), { ...importRecord("José García", "9B"), subject: "Algebra 2" }, importRecord(""), importRecord("Database failure")];
    const result = await createHandler()(importRequest(records));
    assert(result.status === 200);
    const results = await result.json();
    assert(results.map((item: { status: string }) => item.status).join() === "created,created,error,error");
    assert(rows.length === 2 && rows[0].name === "王小明" && rows[1].section === "9B");
    assert(rows[1].subject === "Algebra 2" && rows.every(item => /^\d{7}$/.test(item.access_code)));
    assert(!JSON.stringify(results).includes("Private database failure") && !JSON.stringify(results).includes("access_code"));
    assert(!calls.some(call => call.url.includes("/auth/v1/admin")));
  }, { failName: "Database failure" });
});

Deno.test("CSV retries, repeated records, and concurrent primary-key conflicts never recreate students", async () => {
  await withCsvDatabase(async rows => {
    const handler = createHandler();
    const first = importRecord("王小明");
    let result = await handler(importRequest([first, { ...first, id: crypto.randomUUID() }]));
    let results = await result.json();
    assert(results[0].status === "created" && results[1].status === "existing");
    const originalCode = rows[0].access_code;
    result = await handler(importRequest([{ ...first, id: crypto.randomUUID() }]));
    results = await result.json();
    assert(results[0].status === "existing" && rows.length === 1 && rows[0].access_code === originalCode);
    const concurrent = importRecord("Concurrent Student");
    const outcomes = await Promise.all([handler(importRequest([concurrent])), handler(importRequest([concurrent]))]);
    const statuses = await Promise.all(outcomes.map(async response => (await response.json())[0].status));
    assert(statuses.includes("created") && statuses.includes("existing") && Number(rows.length) === 2);
  });
});

Deno.test("CSV names are not identifiers: ambiguity requires review and distinct students are allowed", async () => {
  await withCsvDatabase(async rows => {
    const handler = createHandler();
    const ambiguous = importRecord("Yoyo", "6B");
    let result = await handler(importRequest([ambiguous]));
    assert((await result.json())[0].status === "error" && rows.length === 1);
    result = await handler(importRequest([{ ...ambiguous, confirmDistinct: true }]));
    assert((await result.json())[0].status === "created" && Number(rows.length) === 2);
    result = await handler(importRequest([{ ...ambiguous, confirmDistinct: true }]));
    assert((await result.json())[0].status === "existing" && Number(rows.length) === 2);
    result = await handler(importRequest([{ ...importRecord("Yoyo"), confirmDistinct: true }]));
    assert((await result.json())[0].status === "created" && Number(rows.length) === 3);
  }, { initial: [row] });
});

Deno.test("school import display-option changes require review and do not replace grades or codes", async () => {
  await withCsvDatabase(async (rows, calls) => {
    const results = await (await createHandler()(importRequest([importRecord("Yoyo"), importRecord("Yoyo 张三"), importRecord("张三")]))).json();
    assert(results.every((item: { status: string }) => item.status === "error"));
    assert(rows.length === 1 && rows[0].access_code === "0123456" && rows[0].grades[0].grade === 89);
    assert(!calls.some(call => call.method === "POST"));
  }, { initial: [{ ...row, name: "Yoyo 张三" }] });
});

Deno.test("school import stores only allowed student fields and never logs or exports ignored metadata", async () => {
  const messages: unknown[][] = [];
  const originalError = console.error;
  console.error = (...values: unknown[]) => { messages.push(values); };
  try {
    await withCsvDatabase(async (rows, calls) => {
      const value = { ...importRecord("Alice 李四"), schoolId: "IGNORED-SCHOOL-ID", rosterNumber: "IGNORED-ROSTER", pinyin: "IGNORED-PINYIN", sex: "IGNORED-SEX", dateOfBirth: "IGNORED-DOB", parentName: "IGNORED-PARENT", parentPhone: "IGNORED-PHONE", parentEmail: "IGNORED-EMAIL" };
      const result = await createHandler()(importRequest([value]));
      assert((await result.json())[0].status === "created");
      assert(rows.length === 1 && !JSON.stringify(rows).includes("IGNORED"));
      assert(calls.filter(call => call.method === "POST").every(call => !call.body.includes("IGNORED")));
      const exported = await (await createHandler()(request({ action: "exportStudents" }, "teacher-jwt"))).json();
      assert(!JSON.stringify(exported).includes("IGNORED"));
      assert(!JSON.stringify(messages).includes("IGNORED"));
    });
  } finally { console.error = originalError; }
});

Deno.test("CSV existing student IDs never overwrite data or create additional class accounts", async () => {
  await withCsvDatabase(async (rows, calls) => {
    const records = [
      { ...importRecord("Yoyo"), studentId: studentA },
      { ...importRecord("Yoyo", "6B"), studentId: studentA },
      { ...importRecord("New"), studentId: studentB },
      { ...importRecord("New"), id: "forged" },
    ];
    const results = await (await createHandler()(importRequest(records))).json();
    assert(results.map((item: { status: string }) => item.status).join() === "existing,error,error,error");
    assert(rows.length === 1 && rows[0].section === "6A");
    assert(!calls.some(call => call.method !== "GET"));
  }, { initial: [row] });
});

Deno.test("CSV creation reuses secure access-code collision retries", async () => {
  await withCsvDatabase(async (rows, calls) => {
    const results = await (await createHandler()(importRequest([importRecord("New")]))).json();
    assert(results[0].status === "created" && rows.length === 1);
    const inserts = calls.filter(call => call.method === "POST");
    assert(inserts.length === 3);
    assert(inserts.every(call => /^\d{7}$/.test(JSON.parse(call.body).access_code)));
    assert(new Set(inserts.map(call => JSON.parse(call.body).id)).size === 1);
  }, { collisions: 2 });
  await withCsvDatabase(async rows => {
    const results = await (await createHandler()(importRequest([importRecord("No code"), importRecord("Next row")]))).json();
    assert(results[0].status === "error" && results[1].status === "created" && rows.length === 1);
    assert(results[0].message.includes("allocate an access code"));
  }, { collisions: 10 });
});

Deno.test("CSV batch bounds and malformed fields are enforced on the server", async () => {
  await withCsvDatabase(async (rows, calls) => {
    const handler = createHandler();
    for (const records of [[], Array.from({ length: 26 }, () => importRecord("A"))]) {
      assert((await handler(importRequest(records))).status === 400);
    }
    const results = await (await handler(importRequest([
      { ...importRecord("A"), section: "" }, { ...importRecord("A"), subject: 12 }, { ...importRecord("A"), name: "x".repeat(121) },
    ]))).json();
    assert(results.every((result: { status: string }) => result.status === "error"));
    assert(rows.length === 0 && !calls.some(call => call.method === "POST"));
  });
});

Deno.test("CSV import and export reject authenticated non-teachers before accessing the roster", async () => {
  await withDatabase(async calls => {
    for (const action of ["importStudents", "exportStudents"]) {
      assert((await createHandler()(request({ action, records: [importRecord("A")] }, "non-teacher-jwt"))).status === 403);
    }
    assert(!calls.some(call => call.url.includes("/students")));
  }, { "/profiles": { role: "student" } });
});

Deno.test("CSV export paginates the entire roster, supports class filters and excludes credentials", async () => {
  const initial = Array.from({ length: 1005 }, (_, index) => ({ ...row, id: `${index}`, name: `Student ${index}`, section: index < 3 ? "6B" : "6A" }));
  await withCsvDatabase(async (_rows, calls) => {
    const handler = createHandler();
    let result = await handler(request({ action: "exportStudents" }, "teacher-jwt"));
    let data = await result.json();
    assert(data.length === 1005 && Object.keys(data[0]).sort().join() === "id,name,section,subject");
    assert(calls.filter(call => call.url.includes("/students")).length === 2);
    assert(calls.filter(call => call.url.includes("/students")).every(call => !call.url.includes("access_code")));
    result = await handler(request({ action: "exportStudents", subject: "Science", section: "6B" }, "teacher-jwt"));
    data = await result.json();
    assert(data.length === 3 && data.every((item: { section: string }) => item.section === "6B"));
    assert((await handler(request({ action: "exportStudents", subject: 12 }, "teacher-jwt"))).status === 400);
  }, { initial });
});

const sharedQuiz = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", kind: "quiz", title: "Cells", max_score: 20,
  date: "2026-10-15", classes: [{ subject: "Science", section: "6A" }], revision: 2,
};
Deno.test("all shared test and quiz operations require a teacher profile", async () => {
  await withDatabase(async calls => {
    for (const action of ["getTestsQuizzes", "getTestQuiz", "saveTestQuiz", "saveTestQuizScores", "deleteTestQuiz", "getStudentTestsQuizzes"]) {
      const result = await createHandler()(request({ action, id: sharedQuiz.id, studentId: studentA }, "non-teacher-jwt"));
      assert(result.status === 403);
    }
    assert(calls.every(call => call.url.includes("/auth/") || call.url.includes("/profiles")));
  }, { "/profiles": { role: "student" } });
});
Deno.test("shared result reads use the authenticated student ID and omit other student data", async () => {
  await withDatabase(async calls => {
    const result = await createHandler()(request({ action: "getStudentGrades", studentToken: token, studentId: studentB }));
    assert(result.status === 200);
    const data = await result.json();
    assert(data.testsQuizzes.length === 1 && data.testsQuizzes[0].score === null);
    assert(Object.keys(data.testsQuizzes[0]).sort().join() === "date,id,kind,maxScore,score,title");
    const rpc = calls.find(call => call.url.includes("axiom_student_tests_quizzes"));
    assert(rpc && JSON.parse(rpc.body).target_student_id === studentA);
    assert(!calls.some(call => call.body.includes(studentB) || call.url.includes(studentB)));
  }, { "/rpc/axiom_student_tests_quizzes": [{ ...sharedQuiz, score: null }] });
});
Deno.test("score table includes applicable students and preserves previously graded students", async () => {
  const other = { ...row, id: studentB, section: "6B" };
  await withDatabase(async calls => {
    const result = await createHandler()(request({ action: "getTestQuiz", id: sharedQuiz.id }, "teacher-jwt"));
    const data = await result.json();
    assert(result.status === 200 && data.item.maxScore === 20);
    assert(data.students.length === 2);
    assert(data.students.find((item: { id: string }) => item.id === studentA).score === null);
    assert(data.students.find((item: { id: string }) => item.id === studentA).applicable);
    assert(data.students.find((item: { id: string }) => item.id === studentB).score === 0);
    assert(!data.students.find((item: { id: string }) => item.id === studentB).applicable);
    assert(data.students.every((item: Record<string, unknown>) => !("accessCode" in item) && !("access_code" in item)));
    assert(calls.find(call => call.url.includes("test_quiz_scores"))?.url.includes(`test_quiz_id=eq.${sharedQuiz.id}`));
  }, {
    "/tests_quizzes": sharedQuiz,
    "/test_quiz_scores": [{ student_id: studentB, score: 0 }],
    "/students": [row, other, { ...row, id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", section: "6C" }],
  });
});
Deno.test("shared creation validates details and allowlists the atomic database input", async () => {
  await withDatabase(async calls => {
    const result = await createHandler()(request({
      action: "saveTestQuiz", id: sharedQuiz.id, revision: null, kind: "quiz", title: " Cells ", maxScore: 20,
      date: "2026-10-15", classes: sharedQuiz.classes, score: 0, studentId: studentB,
    }, "teacher-jwt"));
    assert(result.status === 200);
    const write = calls.find(call => call.url.includes("/rpc/axiom_save_test_quiz"));
    assert(write);
    const payload = JSON.parse(write.body);
    assert(payload.record_id === sharedQuiz.id && payload.expected_revision === null);
    assert(JSON.stringify(payload.details) === JSON.stringify({ kind: "quiz", title: "Cells", maxScore: 20, date: "2026-10-15", classes: sharedQuiz.classes }));
    assert(!calls.some(call => call.url.includes("/grades")));
  }, { "/rpc/axiom_save_test_quiz": sharedQuiz });
});
Deno.test("invalid shared details and scores never reach a database write", async () => {
  const valid = { id: sharedQuiz.id, revision: 2, kind: "quiz", title: "Cells", maxScore: 20, date: "2026-10-15", classes: sharedQuiz.classes };
  await withDatabase(async calls => {
    for (const fields of [
      { kind: "assignment" }, { title: " " }, { maxScore: 0 }, { maxScore: "20" }, { date: "2026-02-30" },
      { classes: [] }, { classes: [null] }, { classes: [...sharedQuiz.classes, ...sharedQuiz.classes] },
      { revision: 1.5 }, { id: "invalid" },
    ]) {
      assert((await createHandler()(request({ action: "saveTestQuiz", ...valid, ...fields }, "teacher-jwt"))).status === 400);
    }
    for (const scores of [[], [{ studentId: studentA, score: -1 }], [{ studentId: studentA, score: "" }],
      [{ studentId: "invalid", score: 5 }], [{ studentId: studentA, score: 0 }, { studentId: studentA, score: null }]]) {
      assert((await createHandler()(request({ action: "saveTestQuizScores", id: sharedQuiz.id, revision: 2, scores }, "teacher-jwt"))).status === 400);
    }
    assert(calls.every(call => call.method === "GET"));
  });
});
Deno.test("score save distinguishes clearing from zero and reports stale revisions", async () => {
  await withDatabase(async calls => {
    const result = await createHandler()(request({ action: "saveTestQuizScores", id: sharedQuiz.id, revision: 2,
      scores: [{ studentId: studentA, score: null }, { studentId: studentB, score: 0 }],
    }, "teacher-jwt"));
    assert(result.status === 200);
    const write = calls.find(call => call.url.includes("/rpc/axiom_save_test_quiz_scores"));
    assert(write);
    const payload = JSON.parse(write.body);
    assert(payload.expected_revision === 2 && payload.scores[0].score === null && payload.scores[1].score === 0);
  });
  await withDatabase(async () => {
    const result = await createHandler()(request({ action: "saveTestQuizScores", id: sharedQuiz.id, revision: 2,
      scores: [{ studentId: studentA, score: 3 }],
    }, "teacher-jwt"));
    assert(result.status === 409);
  }, { "/rpc/axiom_save_test_quiz_scores": new Response(JSON.stringify({ code: "40001", message: "stale revision" }), { status: 409 }) });
});
Deno.test("test deletion checks the selected ID and revision", async () => {
  await withDatabase(async calls => {
    const result = await createHandler()(request({ action: "deleteTestQuiz", id: sharedQuiz.id, revision: 2 }, "teacher-jwt"));
    assert(result.status === 200);
    const deletion = calls.find(call => call.method === "DELETE");
    assert(deletion?.url.includes(`id=eq.${sharedQuiz.id}`) && deletion.url.includes("revision=eq.2"));
    assert(!calls.some(call => call.url.includes("/grades")));
  }, { "/tests_quizzes": [{ id: sharedQuiz.id }] });
});

Deno.test("teacher reset changes only the selected student's code and ignores supplied code/identity fields", async () => {
  let generated = "";
  await withDatabase(async (calls) => {
    const result = await createHandler()(request({
      action: "resetStudentAccessCode", studentId: studentA,
      accessCode: "123", name: "Changed", subject: "Other", grade: 100,
    }, "teacher-jwt"));
    assert(result.status === 200);
    const data = await result.json();
    assert(data.accessCode === generated && /^\d{7}$/.test(generated));
    assert(Object.keys(data).length === 1);
    const updates = calls.filter(call => call.method === "PATCH");
    assert(updates.length === 1 && updates[0].url.includes(`id=eq.${studentA}`));
    assert(!calls.some(call => call.url.includes("/student_sessions") || call.url.includes("/grades")));
  }, { "/students": ({ method, body, url }: { method: string; body: string; url: string }) => {
    assert(method === "PATCH");
    const payload = JSON.parse(body);
    assert(Object.keys(payload).length === 1 && /^\d{7}$/.test(payload.access_code));
    generated = payload.access_code;
    assert(url.includes(`access_code=neq.${generated}`));
    return { access_code: generated };
  } });
});

Deno.test("code reset retries collisions and reports exhausted retries without leaking codes", async () => {
  for (const failures of [2, 10]) {
    let attempts = 0;
    await withDatabase(async (calls) => {
      const result = await createHandler()(request({ action: "resetStudentAccessCode", studentId: studentA }, "teacher-jwt"));
      assert(result.status === (failures === 10 ? 503 : 200));
      assert(attempts === (failures === 10 ? 10 : 3));
      assert(calls.filter(call => call.method === "PATCH").length === attempts);
      if (failures === 10) assert((await result.json()).error === "Could not allocate an access code. Please try again.");
    }, { "/students": ({ body }: { body: string }) => {
      attempts++;
      return attempts <= failures
        ? new Response(JSON.stringify({ code: "23505", message: "private constraint details" }), { status: 409 })
        : { access_code: JSON.parse(body).access_code };
    } });
  }
});

Deno.test("code reset handles unchanged candidates and missing students", async () => {
  for (const exists of [true, false]) {
    let updates = 0;
    await withDatabase(async () => {
      const result = await createHandler()(request({ action: "resetStudentAccessCode", studentId: studentA }, "teacher-jwt"));
      assert(result.status === (exists ? 200 : 404));
      assert(updates === (exists ? 2 : 1));
    }, { "/students": ({ method, body }: { method: string; body: string }) => {
      if (method === "GET") return exists ? { id: studentA } : null;
      updates++;
      return updates === 1 ? null : { access_code: JSON.parse(body).access_code };
    } });
  }
});

Deno.test("code reset rejects non-teachers and malformed student IDs before any update", async () => {
  await withDatabase(async (calls) => {
    assert((await createHandler()(request({ action: "resetStudentAccessCode", studentId: studentA }, "user-jwt"))).status === 403);
    assert(!calls.some(call => call.url.includes("/students")));
  }, { "/profiles": { role: "student" } });
  await withDatabase(async (calls) => {
    assert((await createHandler()(request({ action: "resetStudentAccessCode", studentId: "invalid" }, "teacher-jwt"))).status === 400);
    assert(!calls.some(call => call.url.includes("/students")));
  });
});

Deno.test("every gradebook operation rejects visitors and non-teachers before accessing data", async () => {
  for (const action of ["listGradebooks", "getGradebook", "saveGradebook", "deleteGradebook"]) {
    await withDatabase(async calls => {
      assert((await createHandler()(request({ action, id: studentA }))).status === 401);
      assert(!calls.some(call => call.url.includes("gradebook")));
    });
    await withDatabase(async calls => {
      assert((await createHandler()(request({ action, id: studentA }, "teacher"))).status === 403);
      assert(!calls.some(call => call.url.includes("gradebook")));
    }, { "/profiles": { role: "student" } });
  }
});
Deno.test("gradebook saves allowlist data, preserve zero and use atomic revision checks without mutating the roster or existing grades", async () => {
  const { emptyGradebook } = await import("./gradebook.ts");
  const data = emptyGradebook();
  data.students = [{ id: studentA, name: "Andrew", section: "6A" }];
  data.assignments = [{ id: studentB, title: "Quiz", categoryId: "quizzes", maxScore: 10, date: "2026-12-16" }];
  data.scores = { [studentA]: { [studentB]: 0 } };
  await withDatabase(async calls => {
    const result = await createHandler()(request({ action: "saveGradebook", id: studentA, revision: 3, data: { ...data, accessCode: "ignored" } }, "teacher"));
    assert(result.status === 200);
    const call = calls.find(call => call.url.includes("/rpc/axiom_save_gradebook"));
    assert(call);
    const body = JSON.parse(call.body);
    assert(body.p_revision === 3 && body.p_data.scores[studentA][studentB] === 0 && !("accessCode" in body.p_data));
    assert(!calls.some(call => /\/(students|grades|assessments|tests_quizzes)(\?|$)/.test(call.url) && call.method !== "GET"));
  }, { "/students": [row], "/rpc/axiom_save_gradebook": { id: studentA, title: data.title, term: "", revision: 4, updated_at: "2026-12-16", data } });
  await withDatabase(async calls => {
    const result = await createHandler()(request({ action: "saveGradebook", id: studentA, revision: null, data: { ...data, scores: { [studentA]: { [studentB]: 11 } } } }, "teacher"));
    assert(result.status === 400);
    assert(!calls.some(call => call.url.includes("/rpc/axiom_save_gradebook")));
  }, { "/students": [row] });
  await withDatabase(async () => {
    const result = await createHandler()(request({ action: "saveGradebook", id: studentA, revision: 3, data }, "teacher"));
    assert(result.status === 409);
  }, { "/students": [row], "/rpc/axiom_save_gradebook": new Response(JSON.stringify({ code: "40001", message: "stale" }), { status: 400, headers: { "Content-Type": "application/json" } }) });
});
Deno.test("gradebook reads report not found and deletion requires the current revision", async () => {
  await withDatabase(async () => {
    assert((await createHandler()(request({ action: "getGradebook", id: studentA }, "teacher"))).status === 404);
  });
  await withDatabase(async calls => {
    const response = await createHandler()(request({ action: "deleteGradebook", id: studentA, revision: 4 }, "teacher"));
    assert(response.status === 409);
    const call = calls.find(call => call.url.includes("/gradebooks"));
    assert(call?.method === "DELETE" && call.url.includes("revision=eq.4") && call.url.includes(`id=eq.${studentA}`));
  }, { "/gradebooks": [] });
});

Deno.test("gradebook loads hydrate current roster and saves ignore supplied student names", async () => {
  const { emptyGradebook } = await import("./gradebook.ts");
  const data = emptyGradebook();
  data.students = [{ id: studentA, name: "Old name", section: "old" }];
  const current = [{ ...row, name: "Current name", section: "6B" }, { ...row, id: studentB, name: "New student" }];
  await withDatabase(async () => {
    const result = await createHandler()(request({ action: "getGradebook", id: studentA }, "teacher"));
    assert(result.status === 200);
    const saved = await result.json();
    assert(saved.data.students.length === 2 && saved.data.students[0].name === "Current name");
    assert(saved.data.students[0].section === "6B" && !("access_code" in saved.data.students[0]));
  }, { "/students": current, "/gradebooks": { id: studentA, revision: 1, title: data.title, data } });
  await withDatabase(async calls => {
    const result = await createHandler()(request({ action: "saveGradebook", id: studentA, revision: 1, data }, "teacher"));
    assert(result.status === 200);
    const payload = JSON.parse(calls.find(call => call.url.includes("/rpc/axiom_save_gradebook"))!.body);
    assert(payload.p_data.students.length === 2 && payload.p_data.students[0].name === "Current name");
  }, { "/students": current, "/rpc/axiom_save_gradebook": { id: studentA, revision: 2, title: data.title, data } });
});

Deno.test("leaderboards allow signed-in students and teachers, returning only class labels, names and ranks", async () => {
  const { emptyGradebook } = await import("./gradebook.ts");
  const data = emptyGradebook(); data.classSubject = "Science"; data.classSection = "6A";
  data.assignments = [{ id: "quiz", title: "Quiz", date: "2026-12-16", maxScore: 10, categoryId: "quizzes" }];
  data.scores = { [studentA]: { quiz: 7 }, [studentB]: { quiz: 9 } };
  const overrides = { "/class_sharing_settings": [{ subject: "Science", section: "6A", reports_enabled: false, leaderboard_enabled: true, leaderboard_count: 3, revision: 1 }], "/students": [row, { ...row, id: studentB, name: "Andrew" }], "/gradebooks": [{ id: studentA, title: data.title, term: data.term, revision: 1, updated_at: "2026-12-16", data }] };
  for (const teacher of [false, true]) await withDatabase(async calls => {
    const result = await createHandler()(request({ action: "getLeaderboards", semester: "1", ...(teacher ? {} : { studentToken: token }), studentId: studentB }, teacher ? "teacher" : undefined));
    assert(result.status === 200);
    const leaders = await result.json();
    assert(leaders[0].students[0].name === "Andrew" && leaders[0].students.length === 2);
    assert(Object.keys(leaders[0].students[0]).sort().join() === "name,rank");
    assert(!/score|percent|accessCode|studentId|token/i.test(JSON.stringify(leaders)));
    if (!teacher) assert(calls.some(call => call.url.includes("student_sessions") && call.url.includes("expires_at=gt.")));
  }, overrides);
});
Deno.test("leaderboards reject visitors, expired student sessions and non-teacher Auth identities", async () => {
  await withDatabase(async calls => {
    assert((await createHandler()(request({ action: "getLeaderboards", semester: "1" }))).status === 401);
    assert(!calls.some(call => call.url.includes("gradebooks")));
  });
  await withDatabase(async calls => {
    assert((await createHandler()(request({ action: "getLeaderboards", semester: "1", studentToken: token }))).status === 401);
    assert(!calls.some(call => call.url.includes("gradebooks")));
  }, { "/student_sessions": null });
  await withDatabase(async calls => {
    assert((await createHandler()(request({ action: "getLeaderboards", semester: "1" }, "student"))).status === 403);
    assert(!calls.some(call => call.url.includes("gradebooks")));
  }, { "/profiles": { role: "student" } });
});

Deno.test("sharing controls and student previews are teacher-only", async () => {
  for (const action of ["getClassSharing", "saveClassSharing", "previewStudent"]) {
    await withDatabase(async calls => {
      assert((await createHandler()(request({ action, studentToken: token, studentId: studentA }))).status === 401);
      assert(!calls.some(call => call.url.includes("class_sharing_settings") || call.url.includes("gradebooks")));
    });
    await withDatabase(async () => {
      assert((await createHandler()(request({ action, studentId: studentA }, "not-teacher"))).status === 403);
    }, { "/profiles": { role: "student" } });
  }
});
Deno.test("sharing defaults off and disabled student reports never load gradebooks", async () => {
  await withDatabase(async calls => {
    const result = await createHandler()(request({ action: "getStudentExperience", studentToken: token, studentId: studentB }));
    assert(result.status === 200);
    const value = await result.json();
    assert(value.grades.student.id === studentA && value.progressReportsEnabled === false && value.leaderboardEnabled === false);
    assert(value.progressReports.length === 0 && !calls.some(call => call.url.includes("/gradebooks")));
  }, { "/class_sharing_settings": [], "/students": ({ url }: { url: string }) => url.includes("id=eq.") ? row : [row] });
  await withDatabase(async calls => {
    const result = await createHandler()(request({ action: "getLeaderboards", semester: "1", studentToken: token }));
    assert(result.status === 200 && (await result.json()).length === 0);
    assert(!calls.some(call => call.url.includes("/gradebooks")));
  }, { "/class_sharing_settings": [] });
});
Deno.test("student experience resolves identity from token and returns only own shared score rows", async () => {
  const { emptyGradebook } = await import("./gradebook.ts");
  const data = emptyGradebook(); data.students = [row, { ...row, id: studentB, name: "Other student" }];
  data.assignments = [{ id: "quiz", title: "Quiz", date: "2026-12-16", maxScore: 10, categoryId: "quizzes" }];
  data.scores = { [studentA]: { quiz: 7 }, [studentB]: { quiz: 9 } };
  const overrides = {
    "/class_sharing_settings": [{ subject: "Science", section: "6A", reports_enabled: true, leaderboard_enabled: false, leaderboard_count: 1, revision: 1 }],
    "/students": ({ url }: { url: string }) => url.includes("id=eq.") ? row : [row, { ...row, id: studentB, name: "Other student" }],
    "/gradebooks": [{ id: studentA, title: data.title, term: data.term, revision: 1, updated_at: "2026-12-16", data }],
  };
  await withDatabase(async () => {
    const result = await createHandler()(request({ action: "getStudentExperience", studentToken: token, studentId: studentB }));
    assert(result.status === 200); const value = await result.json();
    assert(value.progressReportsEnabled && value.progressReports[0].data.students.length === 1);
    assert(Object.keys(value.progressReports[0].data.scores).join() === studentA);
    assert(!JSON.stringify(value).includes("Other student") && !JSON.stringify(value).includes("access_code"));
  }, overrides);
  await withDatabase(async () => {
    const result = await createHandler()(request({ action: "getStudentExperience", studentToken: token }));
    assert(result.status === 401);
  }, { ...overrides, "/student_sessions": null });
});
Deno.test("teacher sharing save validates booleans and count and uses revision-checked RPC", async () => {
  const settings = { subject: "Science", section: "6A", reportsEnabled: true, leaderboardEnabled: true, leaderboardCount: 1, revision: null };
  await withDatabase(async calls => {
    assert((await createHandler()(request({ action: "saveClassSharing", settings }, "teacher"))).status === 200);
    const payload = JSON.parse(calls.find(call => call.url.includes("axiom_save_class_sharing"))!.body);
    assert(payload.p_count === 1 && payload.p_reports === true && payload.p_revision === null);
  }, { "/students": [row], "/rpc/axiom_save_class_sharing": { subject: "Science", section: "6A", reports_enabled: true, leaderboard_enabled: true, leaderboard_count: 1, revision: 1 } });
  await withDatabase(async calls => {
    assert((await createHandler()(request({ action: "saveClassSharing", settings: { ...settings, leaderboardCount: 0 } }, "teacher"))).status === 400);
    assert(!calls.some(call => call.url.includes("axiom_save_class_sharing")));
  });
});
