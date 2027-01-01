import logo from './art/logo.webp';

/** The name of the site, at the top of every page. */
export function Logo() {
  return (
    <h1>
      <img src={logo} alt="" width="48" height="48" />
      Casual Game Hub
    </h1>
  );
}
