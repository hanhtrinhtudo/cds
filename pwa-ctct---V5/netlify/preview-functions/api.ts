// A separate function directory keeps the production handler and its credentials
// out of the preview request path, even for direct /.netlify/functions/api calls.
export async function handler() {
  return {
    statusCode: 503,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
    body: JSON.stringify({
      ok: false,
      code: "BACKEND_ISOLATION_UNVERIFIED",
      error: "Chưa xác minh nguồn dữ liệu kiểm thử. API của bản xem trước đang tạm khóa.",
    }),
  };
}
