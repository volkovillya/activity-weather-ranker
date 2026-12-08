/** Services a test's app must have but that the test never calls: any call fails loudly. */
const unused = () => Promise.reject(new Error('not used by this test'));

export const unusedFavorites = { save: unused, list: unused };
