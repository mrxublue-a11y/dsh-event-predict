export class SlError extends Error {
  constructor(code, message, options) {
    super(message, options)
    this.name = 'SlError'
    this.code = code
  }
}

export const ERROR_CODES = ['SL_ARGS', 'SL_IO', 'SL_OUTPUT', 'EP_VALIDATION', 'EP_UNIVERSE']
