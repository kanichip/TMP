self.onmessage = ({ data: { input, options } }) => {
  try {
    self.postMessage({ result: optimize(input, options) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
