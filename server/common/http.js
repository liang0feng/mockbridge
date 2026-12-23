export function asyncRoute(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (err) {
      if (res.headersSent) return next(err);
      return res.status(err.status || 400).json({
        code: err.code || 'REQUEST_FAILED',
        message: err.message || '请求失败',
        detail: err.detail,
      });
    }
  };
}
