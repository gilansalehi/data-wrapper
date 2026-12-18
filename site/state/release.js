import { action } from 'data-wrapper';

// Each view owns its request: a late response cannot update a removed view.
export const loadReleaseInfo = (cleanup, receive, fail) => {
    let active = true;
    cleanup(() => { active = false; });
    fetch('/data/release-info.json')
        .then(response => {
            if (!response.ok) throw new Error(`Release information: ${response.status}`);
            return response.json();
        })
        .then(action(info => { if (active) receive(info); }))
        .catch(action(() => { if (active) fail(); }));
};
