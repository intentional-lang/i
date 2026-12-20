<!-- i -->
## i

This project keeps the intent of its code in i, in the `i/` folder. `i/CONTEXT.md` lists every object, its `.i` file and the code it covers. `i/_spec/` holds the rules of i; read `i/_spec/language.md` and `i/_spec/states.md` before you write any i.

You do not have to stop your work for i. After each commit that changes code without its `.i` files, a recorder starts in the background, writes the `.i` files from the commit and your session, and commits them on top.

When you change what a behaviour does and you know its object, you can update its `.i` file in the same commit: the lines that say what someone sees, and the `code`, `proof`, `state` and `origin` lines. The recorder then has nothing to add. Write a `code`, `proof`, `state` or `origin` line only for code, a test or a commit that exists; the compiler fills them in for a behaviour that is not coded yet.
<!-- /i -->
